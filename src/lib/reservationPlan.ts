import {
    FINANCING_PLAN_IDS,
    getFinancingPlan,
    planToLotTerms,
    planToRanges,
    type FinancingPlanId,
} from '@/services/lotSpecs';

// Lo minimo de Prisma que usa applyReservationPlan, para poder probarlo
// sin base de datos (scripts/test-reservation-plan.ts).
export interface ReservationPlanDb {
    reservation: {
        findUnique(args: any): Promise<any>;
        update(args: any): Promise<any>;
    };
    lot: {
        update(args: any): Promise<any>;
    };
}

/**
 * Se llama cuando Webpay confirma el pago de la RESERVA. Marca el lote como
 * vendido y, si el cliente eligio un plan, escribe sus condiciones en el lote
 * (como hace la asignacion manual de duenio) y la tabla anual en
 * Reservation.legacy_installment_ranges, que leen pagos, cobranza y mora.
 */
export async function applyReservationPlan(
    db: ReservationPlanDb,
    reservationId: string,
    lotId: number
): Promise<{ planId: FinancingPlanId | null; applied: boolean }> {
    const reservation = await db.reservation.findUnique({
        where: { id: reservationId },
        select: { plan: true, legacy_installment_ranges: true, lot: { select: { area_m2: true } } },
    });

    const rawPlan = reservation?.plan as string | null | undefined;
    const planId = rawPlan && (FINANCING_PLAN_IDS as readonly string[]).includes(rawPlan)
        ? (rawPlan as FinancingPlanId)
        : null;
    const plan = planId ? getFinancingPlan(planId, reservation?.lot?.area_m2) : null;

    await db.lot.update({
        where: { id: lotId },
        data: {
            status: 'sold',
            ...(plan ? planToLotTerms(plan) : {}),
            updated_at: new Date(),
        },
    });

    if (plan && reservation?.legacy_installment_ranges == null) {
        await db.reservation.update({
            where: { id: reservationId },
            data: { legacy_installment_ranges: planToRanges(plan) },
        });
    }

    if (rawPlan && !plan) {
        console.error(`[Webpay Commit] Reserva ${reservationId}: plan '${rawPlan}' sin tabla para el lote ${lotId}. Quedan las condiciones del lote.`);
    }

    return { planId, applied: plan != null };
}
