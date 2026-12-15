import { NextRequest, NextResponse } from 'next/server';
import { getInstallmentAmount } from '@/services/lotSpecs';
import { prisma } from '@/lib/prisma';
import { calculateTotalInterest, getInstallmentDueDate, calculateDaysLate, calculateResidualMoraOnPaidInstallments } from '@/lib/financials';
import { sendMoraWebhook } from '@/lib/webhooks';
import { getPortalPostventaState, portalKey } from '@/lib/portal-postventa';

// Alerta de mora. La llama n8n; protegido por el header x-cron-secret.
//
// A quien notificar se decide con los datos del PORTAL (schema pagos), no con
// los de este schema: aca installments_paid quedo congelado en el cutover y
// usarlo hace que se le cobre a gente que ya pago (ver src/lib/portal-postventa.ts).
//
// Parametros:
//   ?test=true   simulacion: NO envia correos ni escribe nada.
//   ?debug=true  agrega el detalle de por que se descarto cada reserva.
//   ?force=true  omite el tope de seguridad.
export async function POST(req: NextRequest) {
    const secret = req.headers.get('x-cron-secret');
    if (secret !== process.env.CRON_SECRET) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const url = new URL(req.url);
    const isTest = url.searchParams.get('test') === 'true';
    const isDebug = url.searchParams.get('debug') === 'true';
    const isForced = url.searchParams.get('force') === 'true';

    // TOPE DE SEGURIDAD: ver la nota en pre-mora/route.ts.
    const maxNotifications = Number(process.env.MORA_MAX_NOTIFICATIONS || 25);

    try {
        const now = new Date();
        const chileNow = new Date(now.toLocaleString("en-US", { timeZone: "America/Santiago" }));
        const month = chileNow.getMonth() + 1;
        const year = chileNow.getFullYear();

        // Estado autoritativo. Si falla, se aborta la corrida entera a proposito.
        let portalState;
        try {
            portalState = await getPortalPostventaState();
        } catch (e: any) {
            console.error('[Cron Mora] No se pudo leer el estado del portal:', e);
            return NextResponse.json({
                error: 'No se pudo leer el estado de postventa del portal. No se envio ninguna notificacion.',
                detalle: e?.message || String(e),
            }, { status: 503 });
        }

        const reservations = await prisma.reservation.findMany({
            where: {
                buyer_id: { not: null },
                lot: { status: { in: ['sold', 'reserved'] } },
                status: { not: 'pending' }
            },
            include: {
                buyer: true,
                lot: true,
                // Solo se usan los comprobantes de MORA para el residuo historico;
                // el estado de pago de cuotas viene del portal.
                receipts: true
            }
        });

        const debugInfo: any[] = [];
        const pendientes: any[] = [];

        // --- FASE 1: armar la lista. No se envia nada todavia. ---
        for (const res of reservations) {
            if (!res.buyer_id || !res.buyer || !res.lot) continue;

            // Estado real segun el portal, no segun este schema.
            const key = portalKey(res.rut, res.lot.number, res.lot.stage);
            const portal = key ? portalState.get(key) : undefined;
            if (!portal) {
                if (isDebug) debugInfo.push({ id: res.id, name: res.buyer.name, reason: 'Sin contraparte en el portal', key });
                continue;
            }

            const installmentsPaid = portal.installmentsPaid;
            const totalCuotas = res.lot.cuotas || 0;

            if (installmentsPaid >= totalCuotas) {
                if (isDebug) debugInfo.push({ id: res.id, name: res.buyer.name, reason: 'All installments paid' });
                continue;
            }

            if (portal.moraFrozen) {
                if (isDebug) debugInfo.push({ id: res.id, name: res.buyer.name, reason: 'Mora is frozen' });
                continue;
            }

            // Ya subio comprobante de cuota este mes (aprobado o en revision).
            if (portal.hasCurrentMonthReceipt) {
                if (isDebug) debugInfo.push({ id: res.id, name: res.buyer.name, reason: 'Tiene comprobante de cuota de este mes en el portal' });
                continue;
            }

            const nextInstallmentNum = installmentsPaid + 1;

            const customStart = res.legacy_installment_start_date ? new Date(res.legacy_installment_start_date) : null;
            const customDueDay = customStart ? customStart.getDate() : null;
            const baseDate = customStart || res.created_at;

            // El portal permite fijar a mano la fecha de la proxima cuota; se respeta.
            const dueDate = portal.nextPaymentDate
                ?? getInstallmentDueDate(baseDate, nextInstallmentNum, Boolean(res.is_legacy), customDueDay, Boolean(res.is_promo));

            // Si vence en un mes futuro, todavia no esta atrasada.
            const dueMonth = dueDate.getMonth() + 1;
            const dueYear = dueDate.getFullYear();
            if (dueYear > year || (dueYear === year && dueMonth > month)) {
                if (isDebug) debugInfo.push({ id: res.id, name: res.buyer.name, reason: 'Vence en un mes futuro', dueDate });
                continue;
            }

            const interest = calculateTotalInterest(
                res.lot.price_total_clp || 0,
                res.lot.area_m2 || 200,
                dueDate,
                res.is_legacy,
                chileNow,
                portal.moraFrozen,
                // @ts-ignore
                res.legacy_debt_start_date,
                // @ts-ignore
                res.legacy_debt_end_date
            );

            // interest > 0 significa que ya paso el corte de gracia.
            if (interest <= 0) {
                if (isDebug) debugInfo.push({ id: res.id, name: res.buyer.name, reason: 'Sin interes acumulado (aun en gracia)', dueDate });
                continue;
            }

            const daysLate = calculateDaysLate(
                dueDate,
                chileNow,
                res.is_legacy,
                res.legacy_debt_start_date,
                // @ts-ignore
                res.legacy_debt_end_date
            );

            // ANTI-SPAM: no repetir la alerta de mora dentro del mismo mes.
            if (!isTest) {
                const existingNotification = await prisma.notification.findFirst({
                    where: {
                        user_id: res.buyer_id,
                        type: 'payment_late',
                        created_at: {
                            gte: new Date(`${year}-${String(month).padStart(2, '0')}-01`),
                        }
                    }
                });
                if (existingNotification) {
                    if (isDebug) debugInfo.push({ id: res.id, name: res.buyer.name, reason: 'Ya notificado este mes' });
                    continue;
                }
            }

            // Monto de la cuota que se cobra, segun la tabla anual de la reserva.
            const valorCuota = getInstallmentAmount(
                nextInstallmentNum,
                totalCuotas,
                res.lot.valor_cuota || 0,
                res.lot.last_installment_amount || res.lot.valor_cuota || 0,
                res.legacy_installment_ranges
            );

            // Residuo de mora en cuotas YA PAGADAS (mora desacoplada del capital).
            // Se calcula sobre las cuotas pagadas segun el PORTAL.
            const chileNowMidnight = new Date(chileNow);
            chileNowMidnight.setHours(0, 0, 0, 0);
            const residualMoraTotal = calculateResidualMoraOnPaidInstallments({
                baseDate,
                paidCuotas: installmentsPaid,
                isLegacy: Boolean(res.is_legacy),
                customDueDay,
                isPromo: Boolean(res.is_promo),
                currentDate: chileNowMidnight,
                moraFrozen: portal.moraFrozen,
                legacyDebtStartDate: res.legacy_debt_start_date,
                // @ts-ignore
                legacyDebtEndDate: res.legacy_debt_end_date,
                moraReceipts: ((res as any).receipts || []).filter((r: any) => r.scope === 'MORA' && r.status === 'APPROVED'),
                totalLotPrice: res.lot.price_total_clp || 0,
                lotAreaM2: res.lot.area_m2 || 200,
            }).total;

            pendientes.push({
                buyer_id: res.buyer_id,
                total_cuotas: totalCuotas,
                interes_mora: interest,
                dias_atraso: daysLate,
                payload: {
                    reservation_id: res.id,
                    contact_name: res.buyer.name,
                    contact_email: res.buyer.email,
                    lot_number: res.lot.number || '',
                    lot_stage: res.lot.stage || 0,
                    cuota_numero: nextInstallmentNum,
                    monto_cuota: valorCuota,
                    interes_mora: interest,
                    total_a_pagar: valorCuota + interest + residualMoraTotal,
                    dias_atraso: daysLate,
                    link_gestion_terreno: `${process.env.NEXT_PUBLIC_BASE_URL || 'https://aliminlomasdelmar.com'}/user/plots`
                },
            });
        }

        // --- FASE 2: tope de seguridad, antes de enviar el primer correo. ---
        if (!isForced && pendientes.length > maxNotifications) {
            console.error(`[Cron Mora] ABORTADA: ${pendientes.length} notificaciones superan el tope de ${maxNotifications}.`);
            return NextResponse.json({
                ok: false,
                aborted: true,
                message: `Corrida ABORTADA sin enviar nada: se iban a notificar ${pendientes.length} clientes y el tope es ${maxNotifications}. ` +
                    `Revisa la lista; si es correcta, repite la llamada con ?force=true.`,
                would_notify: pendientes.length,
                max: maxNotifications,
                data: pendientes.map((p) => p.payload),
            }, { status: 409 });
        }

        // --- FASE 3: enviar. ---
        if (isTest) {
            return NextResponse.json({
                ok: true,
                test: true,
                message: `Simulacion: se habria notificado a ${pendientes.length} cliente(s). No se envio ningun correo.`,
                data: pendientes.map((p) => p.payload),
                debug: isDebug ? debugInfo : undefined,
            });
        }

        const notifiedUsers: any[] = [];
        for (const p of pendientes) {
            await sendMoraWebhook(p.payload);

            await prisma.notification.create({
                data: {
                    user_id: p.buyer_id,
                    type: 'payment_late',
                    title: '⚠️ Alerta de Mora',
                    message: `Tu cuota ${p.payload.cuota_numero}/${p.total_cuotas} se encuentra vencida. Se ha generado un interés de $${p.interes_mora.toLocaleString('es-CL')} por ${p.dias_atraso} días de atraso.`,
                }
            });

            notifiedUsers.push(p.payload);
        }

        return NextResponse.json({
            ok: true,
            message: `Proceso completado. Notificaciones enviadas: ${notifiedUsers.length}`,
            data: notifiedUsers,
            debug: isDebug ? debugInfo : undefined
        });

    } catch (error) {
        console.error('[Cron Mora] Error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
