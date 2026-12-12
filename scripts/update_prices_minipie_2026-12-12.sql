-- Carga la Promocion Minipie (Navidad / verano 2026-27) en los lotes
-- disponibles de las etapas 1, 2 y 3, con los valores publicados en
-- https://aliminspa.cl/verano/lomas-del-mar ("Tu plan, en pesos").
--
--   Tramo 200 m2 (area 200-299)
--     total a credito 45.890.000 | pie 1.500.000 | contado 33.000.000
--     71 cuotas, cuota anio 1 550.000, cuota final 890.000
--
--   Tramo 390 m2 (area 300-399)
--     total a credito 54.890.000 | pie 3.500.000 | contado 41.000.000
--     81 cuotas, cuota anio 1 550.000, cuota final 590.000
--
-- OJO: la cuota del minipie SUBE una vez al anio (tabla del contrato):
--   200 m2: 550k (1-12) 578k (13-24) 606k (25-36) 637k (37-48)
--           669k (49-60) 702k (61-70) final 890k (71)
--   390 m2: 550k (1-12) 578k (13-24) 606k (25-36) 637k (37-48)
--           669k (49-60) 702k (61-72) 737k (73-80) final 590k (81)
-- El modelo Lot solo guarda UNA cuota fija (valor_cuota) + la ultima.
-- Aqui valor_cuota = cuota del anio 1 (550.000). Por eso
-- (cuotas-1)*valor_cuota + ultima NO cierra con price_total - pie:
-- la diferencia son los reajustes anuales. La tabla completa se muestra
-- en el front (src/services/lotSpecs.ts, MINIPIE_PLANS).
--
-- Solo toca status='available' y etapas 1-3 (igual que el script del
-- 2026-08-09). Vendidos y reservados conservan su precio pactado.
--
-- COMO EJECUTAR EN ADMINER: cada envio abre su propia conexion. Pegar el
-- BLOQUE A completo, revisar, y despues el BLOQUE B completo en otro envio.


-- #####################################################################
-- BLOQUE A -- respaldo y revision. No modifica datos existentes.
-- #####################################################################

CREATE TABLE "_bkp_lot_precios_20261212" AS
    SELECT * FROM "Lot" WHERE status = 'available';

-- Conteo por tramo (solo lo que el BLOQUE B va a tocar).
SELECT CASE
         WHEN area_m2 >= 200 AND area_m2 < 300 THEN 'tramo 200'
         WHEN area_m2 >= 300 AND area_m2 < 400 THEN 'tramo 390'
         ELSE 'FUERA DE RANGO (no se toca)'
       END AS tramo,
       COUNT(*)
FROM "Lot"
WHERE status = 'available' AND stage <> 4
GROUP BY 1 ORDER BY 1;

-- Precios actuales de los disponibles (deberian ser los de agosto).
SELECT stage, area_m2, price_total_clp, pie, cuotas, valor_cuota,
       last_installment_amount, COUNT(*) AS lotes
FROM "Lot"
WHERE status = 'available'
GROUP BY stage, area_m2, price_total_clp, pie, cuotas, valor_cuota, last_installment_amount
ORDER BY stage, area_m2;


-- #####################################################################
-- BLOQUE B -- aplica los precios minipie.
-- #####################################################################

BEGIN;

-- Tramo 200 m2
UPDATE "Lot"
SET price_total_clp         = 45890000,
    pie                     = 1500000,
    cuotas                  = 71,
    valor_cuota             = 550000,
    last_installment_amount = 890000,
    updated_at              = NOW()
WHERE status = 'available'
  AND stage <> 4
  AND area_m2 >= 200 AND area_m2 < 300;

-- Tramo 390 m2
UPDATE "Lot"
SET price_total_clp         = 54890000,
    pie                     = 3500000,
    cuotas                  = 81,
    valor_cuota             = 550000,
    last_installment_amount = 590000,
    updated_at              = NOW()
WHERE status = 'available'
  AND stage <> 4
  AND area_m2 >= 300 AND area_m2 < 400;

-- Verificacion. Esperado: etapas 1-3 solo con estas dos combinaciones
--   45.890.000 | 1.500.000 | 71 | 550.000 | 890.000
--   54.890.000 | 3.500.000 | 81 | 550.000 | 590.000
SELECT stage, area_m2, price_total_clp, pie, cuotas, valor_cuota,
       last_installment_amount, COUNT(*) AS lotes
FROM "Lot"
WHERE status = 'available'
GROUP BY stage, area_m2, price_total_clp, pie, cuotas, valor_cuota, last_installment_amount
ORDER BY stage, area_m2;

COMMIT;
-- Si algo no cuadra, en vez de COMMIT: ROLLBACK;


-- #####################################################################
-- REVERTIR (si ya se hizo COMMIT y hay que volver a los precios de agosto)
-- #####################################################################
-- BEGIN;
-- UPDATE "Lot" l
--    SET price_total_clp = b.price_total_clp, pie = b.pie, cuotas = b.cuotas,
--        valor_cuota = b.valor_cuota, last_installment_amount = b.last_installment_amount,
--        updated_at = NOW()
--   FROM "_bkp_lot_precios_20261212" b
--  WHERE l.id = b.id AND l.status = 'available';
-- COMMIT;
