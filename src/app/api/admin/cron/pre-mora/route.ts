import { NextRequest, NextResponse } from 'next/server';
import { getInstallmentAmount } from '@/services/lotSpecs';
import { prisma } from '@/lib/prisma';
import { calculateTotalInterest, getInstallmentDueDate, calculateDailyInterest } from '@/lib/financials';
import { sendMoraWebhook } from '@/lib/webhooks';
import { getPortalPostventaState, portalKey } from '@/lib/portal-postventa';

// Aviso de "ultimo dia para pagar sin interes". Lo llama n8n; protegido por
// el header x-cron-secret.
//
// A quien notificar se decide con los datos del PORTAL (schema pagos), no con
// los de este schema: aca installments_paid quedo congelado en el cutover y
// usarlo hace que se le avise a gente que ya pago (ver src/lib/portal-postventa.ts).
//
// Parametros:
//   ?test=true   simulacion: NO envia correos ni escribe nada. Devuelve a quien
//                le habria llegado. Es el modo seguro para probar desde n8n.
//   ?debug=true  agrega el detalle de por que se descarto cada reserva.
//   ?force=true  omite el tope de seguridad (ver TOPE mas abajo).
export async function POST(req: NextRequest) {
    const secret = req.headers.get('x-cron-secret');
    if (secret !== process.env.CRON_SECRET) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const url = new URL(req.url);
    const isTest = url.searchParams.get('test') === 'true';
    const isDebug = url.searchParams.get('debug') === 'true';
    const isForced = url.searchParams.get('force') === 'true';

    // TOPE DE SEGURIDAD: si la corrida pretende notificar a mas gente que esto,
    // se aborta sin enviar nada y se devuelve la lista para revisarla a mano.
    // El 10-08-2026 un desfase de datos mando el aviso a todo el proyecto de una;
    // este tope existe para que un error de datos no vuelva a llegar al cliente.
    const maxNotifications = Number(process.env.MORA_MAX_NOTIFICATIONS || 25);

    try {
        const now = new Date();
        const chileNow = new Date(now.toLocaleString("en-US", { timeZone: "America/Santiago" }));
        const month = chileNow.getMonth() + 1;
        const year = chileNow.getFullYear();

        // Estado autoritativo. Si esto falla, se cae la corrida entera a proposito:
        // preferimos no enviar nada antes que enviar con los datos locales viejos.
        let portalState;
        try {
            portalState = await getPortalPostventaState();
        } catch (e: any) {
            console.error('[Cron Pre-Mora] No se pudo leer el estado del portal:', e);
            return NextResponse.json({
                error: 'No se pudo leer el estado de postventa del portal. No se envio ninguna notificacion.',
                detalle: e?.message || String(e),
            }, { status: 503 });
        }

        const reservations = await prisma.reservation.findMany({
            where: {
                buyer_id: { not: null },
                lot: { status: { in: ['sold', 'reserved'] } },
                status: { not: 'pending' } // Excluye carros de compra nunca pagados
            },
            // Los comprobantes locales ya no se consultan: los pagos vigentes
            // viven en el portal y entran por getPortalPostventaState().
            include: { buyer: true, lot: true }
        });

        const debugInfo: any[] = [];
        const pendientes: any[] = [];

        // --- FASE 1: armar la lista. No se envia nada todavia. ---
        for (const res of reservations) {
            if (!res.buyer_id || !res.buyer || !res.lot) {
                if (isDebug) debugInfo.push({ id: res.id, reason: 'Missing buyer_id, buyer, or lot' });
                continue;
            }

            // Estado real segun el portal, no segun este schema.
            const key = portalKey(res.rut, res.lot.number, res.lot.stage);
            const portal = key ? portalState.get(key) : undefined;
            if (!portal) {
                // Sin contraparte en el portal no hay forma de saber si pago.
                // No se notifica: el portal es la fuente de verdad de postventa.
                if (isDebug) debugInfo.push({ id: res.id, name: res.buyer.name, reason: 'Sin contraparte en el portal', key });
                continue;
            }

            const installmentsPaid = portal.installmentsPaid;
            const totalCuotas = res.lot.cuotas || 0;

            if (installmentsPaid >= totalCuotas) {
                if (isDebug) debugInfo.push({ id: res.id, name: res.buyer.name, reason: 'All installments paid' });
                continue;
            }

            // Mora congelada (bandera o estado) segun el portal: se salta completo.
            if (portal.moraFrozen) {
                if (isDebug) debugInfo.push({ id: res.id, name: res.buyer.name, reason: 'Mora is frozen' });
                continue;
            }

            // Ya subio comprobante de cuota este mes (aprobado o en revision):
            // no se le apura mientras postventa lo revisa.
            if (portal.hasCurrentMonthReceipt) {
                if (isDebug) debugInfo.push({ id: res.id, name: res.buyer.name, reason: 'Tiene comprobante de cuota de este mes en el portal' });
                continue;
            }

            const nextInstallmentNum = installmentsPaid + 1;
            const customStart = res.legacy_installment_start_date ? new Date(res.legacy_installment_start_date) : null;
            const customDueDay = customStart ? customStart.getDate() : null;
            const isLegacyBool = Boolean(res.is_legacy);
            const baseDate = res.legacy_installment_start_date
                ? new Date(res.legacy_installment_start_date).toISOString()
                : res.created_at.toISOString();

            // El portal permite al admin fijar a mano la fecha de la proxima cuota
            // y su panel la respeta; aca se respeta igual para no discrepar con
            // lo que postventa esta viendo en pantalla.
            const nextDueDate = portal.nextPaymentDate
                ?? getInstallmentDueDate(baseDate, nextInstallmentNum, isLegacyBool, customDueDay, Boolean(res.is_promo));

            const penaltyAmount = calculateTotalInterest(
                res.lot.price_total_clp || 0,
                res.lot.area_m2 || 200,
                nextDueDate,
                isLegacyBool,
                chileNow,
                portal.moraFrozen,
                res.legacy_debt_start_date,
                // @ts-ignore
                res.legacy_debt_end_date
            );

            let isGracePeriod = false;
            const isLate = penaltyAmount > 0;

            if (!isLate && nextDueDate && chileNow >= nextDueDate) {
                isGracePeriod = true;
            }

            if (!isGracePeriod && !isLate) {
                if (isDebug) debugInfo.push({ id: res.id, name: res.buyer.name, reason: 'Up to date', nextDueDate });
                continue;
            }

            // true = recordatorio (gracia), false = alerta (mora)
            const isPreMora = isGracePeriod && !isLate;

            // ANTI-SPAM: no repetir el mismo tipo de aviso dentro del mismo mes.
            if (!isTest) {
                const typeToCheck = isPreMora ? 'payment_warning' : 'payment_late';
                const existingNotification = await prisma.notification.findFirst({
                    where: {
                        user_id: res.buyer_id,
                        type: typeToCheck,
                        created_at: {
                            gte: new Date(`${year}-${String(month).padStart(2, '0')}-01`),
                        }
                    }
                });
                if (existingNotification) {
                    if (isDebug) debugInfo.push({ id: res.id, name: res.buyer.name, reason: 'Already notified this month for this status', type: typeToCheck });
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
            const daily = calculateDailyInterest(res.lot.price_total_clp || 0, res.lot.area_m2 || 200);
            const daysLate = daily > 0 ? Math.round(penaltyAmount / daily) : 0;

            pendientes.push({
                buyer_id: res.buyer_id,
                is_pre_mora_flag: isPreMora,
                total_cuotas: totalCuotas,
                payload: {
                    reservation_id: res.id,
                    contact_name: res.buyer.name,
                    contact_email: res.buyer.email,
                    lot_number: res.lot.number || '',
                    lot_stage: res.lot.stage || 0,
                    cuota_numero: nextInstallmentNum,
                    monto_cuota: valorCuota,
                    interes_mora: penaltyAmount,
                    total_a_pagar: valorCuota + penaltyAmount,
                    dias_atraso: daysLate,
                    is_pre_mora: isPreMora,
                    link_gestion_terreno: `${process.env.NEXT_PUBLIC_BASE_URL || 'https://aliminlomasdelmar.com'}/user/plots`
                },
            });
        }

        // --- FASE 2: tope de seguridad, antes de enviar el primer correo. ---
        if (!isForced && pendientes.length > maxNotifications) {
            console.error(`[Cron Pre-Mora] ABORTADA: ${pendientes.length} notificaciones superan el tope de ${maxNotifications}.`);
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
                    type: p.is_pre_mora_flag ? 'payment_warning' : 'payment_late',
                    title: p.is_pre_mora_flag ? '⚠️ Aviso de Vencimiento' : '🚨 Alerta de Mora',
                    message: p.is_pre_mora_flag
                        ? `Tu cuota ${p.payload.cuota_numero}/${p.total_cuotas} venció. Tienes pocos días de gracia restantes para pagar sin intereses.`
                        : `Tu cuota ${p.payload.cuota_numero}/${p.total_cuotas} está en mora. Se ha generado un interés de $${p.payload.interes_mora.toLocaleString('es-CL')}.`,
                }
            });

            notifiedUsers.push(p.payload);
        }

        return NextResponse.json({
            ok: true,
            message: `Proceso completado. Alertas enviadas: ${notifiedUsers.length}`,
            data: notifiedUsers,
            debug: isDebug ? debugInfo : undefined
        });

    } catch (error) {
        console.error('[Cron Pre-Mora] Error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
