import { LotDimensions } from '@/types';

// ====== ESPECIFICACIONES DE LOTES - FUENTE DE VERDAD ======
// NO modificar sin instrucción explícita del usuario

export interface LotSpec {
  stage: number;
  stageLotNumber: number;
  area_m2: number | null;
  forceSold: boolean;
  dimensions: LotDimensions;
}

export const getStageLotSpec = (stage: number, stageLotNumber: number): LotSpec | null => {
  if (!Number.isFinite(stageLotNumber) || stageLotNumber < 1) return null;

  const dimensions = NULL_DIMENSIONS;
  let area_m2: number | null = null;
  let forceSold = false;

  if (stage === 1) {
    if (stageLotNumber === 1) {
      area_m2 = 326.23;
      forceSold = true;
    } else if (stageLotNumber >= 2 && stageLotNumber <= 27) {
      area_m2 = 200;
    } else if (stageLotNumber === 28) {
      area_m2 = 344.2;
    } else if (stageLotNumber >= 29 && stageLotNumber <= 46) {
      area_m2 = 390;
    } else if (stageLotNumber === 47) {
      area_m2 = 236.97;
    } else {
      return null;
    }

    // Etapa 1 vendidos: 1, 2, 5, 6, 8, 28, 37, 42, 45, 46
    if ([1, 2, 5, 6, 8, 28, 37, 42, 45, 46].includes(stageLotNumber)) {
      forceSold = true;
    }
  } else if (stage === 2) {
    // Etapa 2 vendidos: 1, 29, 47
    if (stageLotNumber === 1) {
      area_m2 = 374.13;
    } else if (stageLotNumber >= 2 && stageLotNumber <= 27) {
      area_m2 = 200;
    } else if (stageLotNumber === 28) {
      area_m2 = 211.72;
    } else if (stageLotNumber === 29) {
      area_m2 = null;
    } else if (stageLotNumber === 30) {
      area_m2 = 361.08;
    } else if (stageLotNumber >= 31 && stageLotNumber <= 46) {
      area_m2 = 390;
    } else if (stageLotNumber === 47) {
      area_m2 = 303.52;
    } else {
      return null;
    }

    if ([1, 29, 47].includes(stageLotNumber)) {
      forceSold = true;
    }
  } else if (stage === 3) {
    // Etapa 3 vendidos: 26, 27, 42, 43
    if (stageLotNumber >= 1 && stageLotNumber <= 25) {
      area_m2 = 200;
    } else if (stageLotNumber === 26 || stageLotNumber === 27) {
      area_m2 = null;
    } else if (stageLotNumber >= 28 && stageLotNumber <= 41) {
      area_m2 = 390;
    } else if (stageLotNumber === 42 || stageLotNumber === 43) {
      area_m2 = (stageLotNumber === 42) ? 390 : null;
    } else {
      return null;
    }

    if ([26, 27, 42, 43].includes(stageLotNumber)) {
      forceSold = true;
    }
  } else if (stage === 4) {
    // Etapa 4 vendidos: 25, 41, 44, 45, 65
    if (stageLotNumber === 1) {
      area_m2 = 249.24;
    } else if (stageLotNumber === 2) {
      area_m2 = 239.18;
    } else if (stageLotNumber === 3) {
      area_m2 = 228.91;
    } else if (stageLotNumber === 4) {
      area_m2 = 215.63;
    } else if (stageLotNumber === 5) {
      area_m2 = 201.33;
    } else if (stageLotNumber >= 6 && stageLotNumber <= 23) {
      area_m2 = 200;
    } else if (stageLotNumber === 24) {
      area_m2 = 293.3;
    } else if (stageLotNumber === 25) {
      area_m2 = 449.28;
    } else if (stageLotNumber >= 26 && stageLotNumber <= 40) {
      area_m2 = 200;
    } else if (stageLotNumber === 41) {
      area_m2 = null;
    } else if (stageLotNumber === 42) {
      area_m2 = 294.07;
    } else if (stageLotNumber === 43) {
      area_m2 = 308.84;
    } else if (stageLotNumber === 44 || stageLotNumber === 45) {
      area_m2 = null;
    } else if (stageLotNumber === 46) {
      area_m2 = 316.56;
    } else if (stageLotNumber === 47) {
      area_m2 = 232.04;
    } else if (stageLotNumber === 48) {
      area_m2 = 208.79;
    } else if (stageLotNumber >= 49 && stageLotNumber <= 64) {
      area_m2 = 390;
    } else if (stageLotNumber === 65) {
      area_m2 = null;
    } else {
      return null;
    }

    if ([25, 41, 44, 45, 65].includes(stageLotNumber)) {
      forceSold = true;
    }
  } else {
    return null;
  }

  return {
    stage,
    stageLotNumber,
    area_m2,
    forceSold,
    dimensions,
  };
};

const NULL_DIMENSIONS: LotDimensions = { front_m: null, depth_m: null, width_m: null, other_side_m: null, notes: null };

const getStageAndIndexByLotId = (lotId: number): { stage: number; index: number } | null => {
  // Stage 1: 1-47 (Standard)
  if (lotId >= 1 && lotId <= 47) return { stage: 1, index: lotId - 1 };

  // Stage 2: 48-131 range is mixed. Based on defaultMapOverrides.json:
  // L1-L43 -> IDs 50-92
  if (lotId >= 50 && lotId <= 92) return { stage: 2, index: lotId - 50 }; // 50->0(#1), 92->42(#43)

  // S2 Special Cases (from overrides)
  if (lotId === 199) return { stage: 2, index: 43 }; // #44
  if (lotId === 198) return { stage: 2, index: 44 }; // #45
  if (lotId === 197) return { stage: 2, index: 45 }; // #46
  if (lotId === 48) return { stage: 2, index: 46 }; // #47

  // Stage 3:
  // L1-L39 -> IDs 93-131 (Standard-ish)
  if (lotId >= 93 && lotId <= 131) return { stage: 3, index: lotId - 93 };

  // S3 Special Cases
  if (lotId === 49) return { stage: 3, index: 39 }; // #40
  if (lotId === 203) return { stage: 3, index: 40 }; // #41
  if (lotId === 202) return { stage: 3, index: 41 }; // #42
  if (lotId === 201) return { stage: 3, index: 42 }; // #43

  // Stage 4: 132-196 (Trimmed to avoid S2 special IDs 197-199)
  if (lotId >= 132 && lotId <= 196) return { stage: 4, index: lotId - 132 };

  return null;
};

/**
 * Obtiene las especificaciones de un lote por su id.
 */
export const getLotSpec = (lotId: number): LotSpec | null => {
  const info = getStageAndIndexByLotId(lotId);
  if (!info) return null;

  const { stage, index } = info;
  const stageLotNumber = index + 1;
  return getStageLotSpec(stage, stageLotNumber);
};

// ====== REGLAS DE PRECIOS ======
// Precios en CLP

export const PRICING_RULES = {
  PRICE_200M2: 45890000,
  PRICE_390M2: 54890000,
} as const;

/**
 * Calcula el precio total y precio por m2 según el área del lote.
 * Reglas:
 * - área = 200 m² → totalPrice = 45,890,000 CLP
 * - área = 390 m² → totalPrice = 54,890,000 CLP
 * - otro → totalPrice = null (mostrar "Consultar")
 */
export const calculateLotPricing = (area: number | null): { totalPrice: number | null; pricePerM2: number | null } => {
  if (area != null && area >= 200 && area <= 299) {
    return {
      totalPrice: PRICING_RULES.PRICE_200M2,
      pricePerM2: Math.round(PRICING_RULES.PRICE_200M2 / area),
    };
  }
  if (area != null && area >= 300 && area <= 399) {
    return {
      totalPrice: PRICING_RULES.PRICE_390M2,
      pricePerM2: Math.round(PRICING_RULES.PRICE_390M2 / area),
    };
  }
  // Otros casos: consultar
  return {
    totalPrice: null,
    pricePerM2: null,
  };
};

// Precio alternativo pagando al contado (aliminspa.cl, dic 2026).
// Vive solo en el front: el modelo Lot no tiene columna para este valor.
export const CASH_PRICING_RULES = {
  CASH_PRICE_200M2: 33000000,
  CASH_PRICE_390M2: 41000000,
} as const;

// ====== PROMOCION MINIPIE (aliminspa.cl/verano/lomas-del-mar, dic 2026) ======
// La cuota sube una vez al anio segun esta tabla, que es parte del contrato.
// La base (Lot) solo guarda la cuota del anio 1 y la cuota final; el detalle
// anual vive aqui. Ver scripts/update_prices_minipie_2026-12-12.sql.
export interface InstallmentStep {
  label: string;
  from: number;
  to: number;
  amount: number;
}

export interface MinipiePlan {
  pie: number;
  cuotas: number;
  totalCredito: number;
  steps: InstallmentStep[];
}

export const MINIPIE_PLANS: Record<'200' | '390', MinipiePlan> = {
  '200': {
    pie: 1500000,
    cuotas: 71,
    totalCredito: 45890000,
    steps: [
      { label: 'Año 1', from: 1, to: 12, amount: 550000 },
      { label: 'Año 2', from: 13, to: 24, amount: 578000 },
      { label: 'Año 3', from: 25, to: 36, amount: 606000 },
      { label: 'Año 4', from: 37, to: 48, amount: 637000 },
      { label: 'Año 5', from: 49, to: 60, amount: 669000 },
      { label: 'Año 6', from: 61, to: 70, amount: 702000 },
      { label: 'Cuota final', from: 71, to: 71, amount: 890000 },
    ],
  },
  '390': {
    pie: 3500000,
    cuotas: 81,
    totalCredito: 54890000,
    steps: [
      { label: 'Año 1', from: 1, to: 12, amount: 550000 },
      { label: 'Año 2', from: 13, to: 24, amount: 578000 },
      { label: 'Año 3', from: 25, to: 36, amount: 606000 },
      { label: 'Año 4', from: 37, to: 48, amount: 637000 },
      { label: 'Año 5', from: 49, to: 60, amount: 669000 },
      { label: 'Año 6', from: 61, to: 72, amount: 702000 },
      { label: 'Año 7', from: 73, to: 80, amount: 737000 },
      { label: 'Cuota final', from: 81, to: 81, amount: 590000 },
    ],
  },
};

export const getMinipiePlan = (area: number | null | undefined): MinipiePlan | null => {
  if (area == null) return null;
  if (area >= 200 && area <= 299) return MINIPIE_PLANS['200'];
  if (area >= 300 && area <= 399) return MINIPIE_PLANS['390'];
  return null;
};

// ====== PIE NORMAL (aliminspa.cl/verano/lomas-del-mar, dic 2026) ======
// Misma logica que el minipie: la cuota sube una vez al anio segun la tabla.
export const PIE_NORMAL_PLANS: Record<'200' | '390', MinipiePlan> = {
  '200': {
    pie: 5500000,
    cuotas: 56,
    totalCredito: 38890000,
    steps: [
      { label: 'Año 1', from: 1, to: 12, amount: 550000 },
      { label: 'Año 2', from: 13, to: 24, amount: 575000 },
      { label: 'Año 3', from: 25, to: 36, amount: 601000 },
      { label: 'Año 4', from: 37, to: 48, amount: 628000 },
      { label: 'Año 5', from: 49, to: 55, amount: 656000 },
      { label: 'Cuota final', from: 56, to: 56, amount: 550000 },
    ],
  },
  '390': {
    pie: 7500000,
    cuotas: 68,
    totalCredito: 48890000,
    steps: [
      { label: 'Año 1', from: 1, to: 12, amount: 550000 },
      { label: 'Año 2', from: 13, to: 24, amount: 575000 },
      { label: 'Año 3', from: 25, to: 36, amount: 601000 },
      { label: 'Año 4', from: 37, to: 48, amount: 628000 },
      { label: 'Año 5', from: 49, to: 60, amount: 656000 },
      { label: 'Año 6', from: 61, to: 67, amount: 685000 },
      { label: 'Cuota final', from: 68, to: 68, amount: 475000 },
    ],
  },
};

// ====== PLAN ELEGIDO AL RESERVAR ======
// El cliente elige el plan en el formulario de reserva y queda en
// Reservation.plan. Al confirmarse el pago de la reserva, las condiciones del
// plan se escriben en el Lot (pie, cuotas, cuota, ultima cuota y total, igual
// que hace la asignacion manual de duenio) y la tabla anual en
// Reservation.legacy_installment_ranges, que ya usan pagos y mora.
export type FinancingPlanId = 'minipie' | 'pie_normal';

export const FINANCING_PLAN_IDS: readonly FinancingPlanId[] = ['minipie', 'pie_normal'];

export const FINANCING_PLAN_LABELS: Record<FinancingPlanId, string> = {
  minipie: 'Promoción Minipie',
  pie_normal: 'Pie normal',
};

const areaKey = (area: number | null | undefined): '200' | '390' | null => {
  if (area == null) return null;
  if (area >= 200 && area <= 299) return '200';
  if (area >= 300 && area <= 399) return '390';
  return null;
};

export const getFinancingPlan = (
  planId: FinancingPlanId,
  area: number | null | undefined
): MinipiePlan | null => {
  const key = areaKey(area);
  if (!key) return null;
  return planId === 'minipie' ? MINIPIE_PLANS[key] : PIE_NORMAL_PLANS[key];
};

/** Saldo financiado en cuotas (suma de la tabla). */
export const planSaldo = (plan: MinipiePlan): number =>
  plan.steps.reduce((acc, s) => acc + s.amount * (s.to - s.from + 1), 0);

/** Columnas del Lot que corresponden al plan. */
export const planToLotTerms = (plan: MinipiePlan) => ({
  price_total_clp: plan.totalCredito,
  pie: plan.pie,
  cuotas: plan.cuotas,
  valor_cuota: plan.steps[0].amount,
  last_installment_amount: plan.steps[plan.steps.length - 1].amount,
});

/** Tabla en el formato de Reservation.legacy_installment_ranges. */
export const planToRanges = (plan: MinipiePlan) =>
  plan.steps.map((s) => ({ from: s.from, to: s.to, amount: s.amount }));

/**
 * Monto de la cuota N. La ultima cuota usa last_installment_amount; si la
 * reserva tiene tabla (legacy_installment_ranges) manda la tabla; si no, la
 * cuota fija del lote.
 */
export const getInstallmentAmount = (
  installmentNumber: number,
  totalCuotas: number,
  baseValorCuota: number,
  lastInstallmentAmount: number,
  ranges?: unknown
): number => {
  if (installmentNumber === totalCuotas) return lastInstallmentAmount;
  const parsed = typeof ranges === 'string' ? (() => { try { return JSON.parse(ranges); } catch { return null; } })() : ranges;
  if (Array.isArray(parsed)) {
    for (const r of parsed as Array<{ from: unknown; to: unknown; amount: unknown }>) {
      if (installmentNumber >= Number(r.from) && installmentNumber <= Number(r.to)) {
        return Number(r.amount);
      }
    }
  }
  return baseValorCuota;
};

/**
 * Precio al contado según el área del lote.
 * - 200 a 299 m² → 33.000.000 CLP
 * - 300 a 399 m² → 41.000.000 CLP
 * - otro → null (no se muestra la alternativa)
 */
export const calculateCashPrice = (area: number | null): number | null => {
  if (area == null) return null;
  if (area >= 200 && area <= 299) return CASH_PRICING_RULES.CASH_PRICE_200M2;
  if (area >= 300 && area <= 399) return CASH_PRICING_RULES.CASH_PRICE_390M2;
  return null;
};

/**
 * Determina si un lote debe marcarse como VENDIDO por regla de área.
 * Regla: área > 390 m² → sold
 */
export const shouldBeSoldByAreaRule = (area: number): boolean => {
  return area > 390;
};
