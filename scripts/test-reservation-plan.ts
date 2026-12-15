// Prueba sin base de datos lo que hace la confirmacion de Webpay con el plan
// elegido al reservar, y lo que cobran despues el pie y las cuotas.
// Correr: npx tsx scripts/test-reservation-plan.ts
import assert from 'node:assert/strict';
import { applyReservationPlan } from '../src/lib/reservationPlan';
import { getInstallmentAmount, MINIPIE_PLANS } from '../src/services/lotSpecs';

type Lot = Record<string, any>;
type Res = Record<string, any>;

function fakeDb(lot: Lot, res: Res) {
    return {
        lot,
        res,
        db: {
            reservation: {
                findUnique: async () => ({ ...res, lot: { area_m2: lot.area_m2 } }),
                update: async ({ data }: any) => Object.assign(res, data),
            },
            lot: { update: async ({ data }: any) => Object.assign(lot, data) },
        },
    };
}

// Lote tal como esta hoy en produccion: cargado con el minipie oficial.
const minipieLot = (area: number): Lot => {
    const p = area < 300 ? MINIPIE_PLANS['200'] : MINIPIE_PLANS['390'];
    return {
        id: 1, area_m2: area, status: 'reserved', reservation_amount_clp: 500000,
        price_total_clp: p.totalCredito, pie: p.pie, cuotas: p.cuotas,
        valor_cuota: p.steps[0].amount, last_installment_amount: p.steps[p.steps.length - 1].amount,
    };
};

// Lo que cobra el sistema: pie (init-payment resta la reserva) y cada cuota.
function cobros(lot: Lot, res: Res) {
    const cuota = (n: number) => getInstallmentAmount(n, lot.cuotas, lot.valor_cuota, lot.last_installment_amount || lot.valor_cuota, res.legacy_installment_ranges);
    let totalCuotas = 0;
    for (let i = 1; i <= lot.cuotas; i++) totalCuotas += cuota(i);
    return { pieAPagar: lot.pie - lot.reservation_amount_clp, cuota1: cuota(1), cuota13: cuota(13), ultima: cuota(lot.cuotas), total: lot.pie + totalCuotas };
}

let passed = 0;
async function caso(nombre: string, fn: () => Promise<void>) {
    await fn();
    passed++;
    console.log('OK  ', nombre);
}

(async () => {
    await caso('pie normal 200 m2 (datos del PDF)', async () => {
        const { db, lot, res } = fakeDb(minipieLot(200), { plan: 'pie_normal', legacy_installment_ranges: null });
        const r = await applyReservationPlan(db, 'r1', 1);
        assert.deepEqual(r, { planId: 'pie_normal', applied: true });
        assert.equal(lot.status, 'sold');
        assert.deepEqual([lot.pie, lot.cuotas, lot.price_total_clp, lot.valor_cuota, lot.last_installment_amount], [5500000, 56, 38890000, 550000, 550000]);
        assert.deepEqual(cobros(lot, res), { pieAPagar: 5000000, cuota1: 550000, cuota13: 575000, ultima: 550000, total: 38890000 });
        assert.equal(getInstallmentAmount(55, 56, lot.valor_cuota, lot.last_installment_amount, res.legacy_installment_ranges), 656000);
    });

    await caso('pie normal 390 m2 (datos del PDF)', async () => {
        const { db, lot, res } = fakeDb(minipieLot(390), { plan: 'pie_normal', legacy_installment_ranges: null });
        await applyReservationPlan(db, 'r2', 1);
        assert.deepEqual([lot.pie, lot.cuotas, lot.price_total_clp], [7500000, 68, 48890000]);
        assert.deepEqual(cobros(lot, res), { pieAPagar: 7000000, cuota1: 550000, cuota13: 575000, ultima: 475000, total: 48890000 });
        assert.equal(getInstallmentAmount(61, 68, lot.valor_cuota, lot.last_installment_amount, res.legacy_installment_ranges), 685000);
    });

    await caso('minipie 200 m2: el lote queda igual y se carga la tabla anual', async () => {
        const { db, lot, res } = fakeDb(minipieLot(200), { plan: 'minipie', legacy_installment_ranges: null });
        await applyReservationPlan(db, 'r3', 1);
        assert.deepEqual([lot.pie, lot.cuotas, lot.price_total_clp], [1500000, 71, 45890000]);
        assert.deepEqual(cobros(lot, res), { pieAPagar: 1000000, cuota1: 550000, cuota13: 578000, ultima: 890000, total: 45890000 });
    });

    await caso('minipie 390 m2', async () => {
        const { db, lot, res } = fakeDb(minipieLot(390), { plan: 'minipie', legacy_installment_ranges: null });
        await applyReservationPlan(db, 'r4', 1);
        assert.deepEqual(cobros(lot, res), { pieAPagar: 3000000, cuota1: 550000, cuota13: 578000, ultima: 590000, total: 54890000 });
        assert.equal(getInstallmentAmount(80, 81, lot.valor_cuota, lot.last_installment_amount, res.legacy_installment_ranges), 737000);
    });

    await caso('sin plan (front viejo o etapa 4): solo marca vendido, no toca precios', async () => {
        const before = minipieLot(200);
        const { db, lot, res } = fakeDb({ ...before }, { plan: null, legacy_installment_ranges: null });
        const r = await applyReservationPlan(db, 'r5', 1);
        assert.deepEqual(r, { planId: null, applied: false });
        assert.equal(lot.status, 'sold');
        assert.deepEqual([lot.pie, lot.cuotas, lot.price_total_clp], [before.pie, before.cuotas, before.price_total_clp]);
        assert.equal(res.legacy_installment_ranges, null);
    });

    await caso('plan con valor desconocido: no toca precios', async () => {
        const { db, lot } = fakeDb(minipieLot(200), { plan: 'otro', legacy_installment_ranges: null });
        const origError = console.error; console.error = () => {};
        const r = await applyReservationPlan(db, 'r6', 1);
        console.error = origError;
        assert.deepEqual(r, { planId: null, applied: false });
        assert.equal(lot.pie, 1500000);
    });

    await caso('reserva con tabla ya cargada a mano: no se pisa', async () => {
        const manual = [{ from: 1, to: 56, amount: 123 }];
        const { db, res } = fakeDb(minipieLot(200), { plan: 'pie_normal', legacy_installment_ranges: manual });
        await applyReservationPlan(db, 'r7', 1);
        assert.equal(res.legacy_installment_ranges, manual);
    });

    await caso('confirmacion repetida (doble redirect) deja lo mismo', async () => {
        const { db, lot, res } = fakeDb(minipieLot(200), { plan: 'pie_normal', legacy_installment_ranges: null });
        await applyReservationPlan(db, 'r8', 1);
        const snap = JSON.stringify([lot.pie, lot.cuotas, lot.price_total_clp, res.legacy_installment_ranges]);
        await applyReservationPlan(db, 'r8', 1);
        assert.equal(JSON.stringify([lot.pie, lot.cuotas, lot.price_total_clp, res.legacy_installment_ranges]), snap);
    });

    console.log(`\n${passed} casos OK`);
})().catch((e) => { console.error('FALLO:', e.message); process.exit(1); });
