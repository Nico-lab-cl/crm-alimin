import { prisma } from '@/lib/prisma';

// Estado autoritativo de postventa. NO vive en este schema.
//
// Desde el cutover, los pagos de Lomas se registran en el PORTAL
// (pagos.aliminspa.cl, schema "pagos"). El puente Lomas -> Portal es
// solo-insercion y en un solo sentido: nunca escribe de vuelta. Por eso
// public."Reservation".installments_paid quedo congelado en el valor que tenia
// al momento del cutover, y cualquier decision de cobranza tomada con ese dato
// notifica a gente que ya pago.
//
// Ambas apps comparten la misma base (db-alimin), asi que se puede leer
// pagos."..." por SQL directo, igual que el puente lee public."..." al reves.

export type PortalPostventaState = {
    installmentsPaid: number;
    moraFrozen: boolean;
    nextPaymentDate: Date | null;
    /**
     * Hay un comprobante de cuota de este mes cargado en el portal que todavia
     * no fue rechazado (aprobado o esperando revision). El cliente ya pago o
     * dice haber pagado, asi que no corresponde apurarlo por correo mientras
     * postventa lo revisa.
     */
    hasCurrentMonthReceipt: boolean;
};

const PROJECT_SLUG = 'lomas-del-mar';

/**
 * Clave de identidad de un cliente entre ambos sistemas: rut + lote + etapa.
 * Es la MISMA clave que usa el puente sync-lomas del portal para decidir si una
 * reserva ya existe alla, por lo que ambos lados calzan por construccion.
 * Devuelve null si falta el rut: sin rut no hay identidad y preferimos no
 * notificar antes que notificar al cliente equivocado.
 */
export function portalKey(
    rut: string | null | undefined,
    lotNumber: string | null | undefined,
    lotStage: number | string | null | undefined
): string | null {
    const normRut = (rut || '').trim().toUpperCase().replace(/\./g, '').replace(/-/g, '');
    if (!normRut) return null;
    const number = (lotNumber || '').trim().toUpperCase();
    const stage = String(lotStage ?? '').trim();
    return `${normRut}_${number}_${stage}`;
}

/**
 * Trae de una sola vez el estado de postventa de TODOS los clientes de Lomas
 * que viven en el portal, indexado por portalKey().
 *
 * Lanza si la consulta falla o si vuelve vacia. Es deliberado: quien llama debe
 * abortar la corrida completa. Degradar silenciosamente a los datos locales es
 * exactamente lo que provoco el envio masivo del 10-08-2026.
 */
export async function getPortalPostventaState(): Promise<Map<string, PortalPostventaState>> {
    const rows: any[] = await prisma.$queryRawUnsafe(`
        SELECT r.rut,
               l.number                AS lot_number,
               l.stage                 AS lot_stage,
               r.installments_paid,
               r.mora_frozen,
               r.mora_status,
               r.next_payment_date,
               EXISTS (
                   SELECT 1 FROM pagos."payment_receipts" pr
                   WHERE pr.reservation_id = r.id
                     AND pr.scope IN ('INSTALLMENT', 'CUOTAS')
                     AND coalesce(pr.status, 'PENDING') <> 'REJECTED'
                     -- Inicio del mes en hora de Chile, devuelto a timestamptz para
                     -- comparar contra created_at sin depender del TimeZone de la sesion.
                     AND pr.created_at >= (date_trunc('month', now() AT TIME ZONE 'America/Santiago') AT TIME ZONE 'America/Santiago')
               ) AS has_current_month_receipt
        FROM pagos."reservations" r
        JOIN pagos."lots"     l ON r.lot_id     = l.id
        JOIN pagos."projects" p ON r.project_id = p.id
        WHERE p.slug = $1
    `, PROJECT_SLUG);

    if (!rows.length) {
        throw new Error(
            'El portal no devolvio ninguna reserva de lomas-del-mar. Se aborta la corrida ' +
            'en vez de decidir la cobranza con los datos locales, que estan desactualizados.'
        );
    }

    const map = new Map<string, PortalPostventaState>();
    for (const row of rows) {
        const key = portalKey(row.rut, row.lot_number, row.lot_stage);
        if (!key) continue;
        map.set(key, {
            installmentsPaid: Number(row.installments_paid) || 0,
            // El portal congela la mora por bandera o por estado; ambos valen.
            moraFrozen: row.mora_frozen === true || row.mora_status === 'CONGELADO',
            nextPaymentDate: row.next_payment_date ? new Date(row.next_payment_date) : null,
            hasCurrentMonthReceipt: row.has_current_month_receipt === true,
        });
    }

    return map;
}
