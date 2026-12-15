-- Agrega Reservation.plan: el plan de pago que el cliente elige al reservar
-- en la web ('minipie' o 'pie_normal'). NULL para todas las reservas que ya
-- existen y para las que se asignan a mano desde el dashboard.
--
-- Es una columna nueva y nullable: no toca datos existentes y el codigo
-- actual (sin este cambio) la ignora, asi que se puede correr ANTES del
-- deploy. Correr en Adminer, un solo envio.

ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "plan" TEXT;

-- Verificacion: debe devolver una fila, data_type = text, is_nullable = YES.
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_name = 'Reservation' AND column_name = 'plan';
