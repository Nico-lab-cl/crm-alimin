-- Verificacion del plan elegido al reservar (minipie / pie normal), SOLO LECTURA.
-- Correr en Adminer. No modifica nada.

-- 1) Reservas recientes con plan. Sirve para la prueba sin pagar: despues de
--    llegar a Webpay y anular, debe aparecer una fila con status
--    'pending_payment' y el plan elegido.
SELECT r.created_at, r.status, r.plan, r.name, l.stage, l.number, l.area_m2
FROM "Reservation" r
JOIN "Lot" l ON l.id = r.lot_id
WHERE r.plan IS NOT NULL
ORDER BY r.created_at DESC
LIMIT 20;

-- 2) Reservas PAGADAS con plan: compara lo que quedo en el lote y en la
--    reserva con la tabla oficial (PDF Planes de Pago, dic 2026).
--    Todas las columnas ok_* deben ser true.
WITH esperado(plan, tramo, pie, cuotas, total, ultima) AS (
    VALUES ('minipie',    '200', 1500000, 71, 45890000, 890000),
           ('minipie',    '390', 3500000, 81, 54890000, 590000),
           ('pie_normal', '200', 5500000, 56, 38890000, 550000),
           ('pie_normal', '390', 7500000, 68, 48890000, 475000)
)
SELECT r.created_at, r.plan, r.name, l.stage, l.number, l.area_m2,
       l.pie, l.cuotas, l.price_total_clp, l.last_installment_amount,
       l.pie = e.pie                         AS ok_pie,
       l.cuotas = e.cuotas                   AS ok_cuotas,
       l.price_total_clp = e.total           AS ok_total,
       l.last_installment_amount = e.ultima  AS ok_ultima,
       r.legacy_installment_ranges IS NOT NULL AS ok_tabla
FROM "Reservation" r
JOIN "Lot" l ON l.id = r.lot_id
JOIN esperado e
  ON e.plan = r.plan
 AND e.tramo = CASE WHEN l.area_m2 < 300 THEN '200' ELSE '390' END
WHERE r.status IN ('paid', 'confirmed')
ORDER BY r.created_at DESC;
