BEGIN;

ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS products_quantity_check,
  DROP CONSTRAINT IF EXISTS products_quantity_nonnegative;
ALTER TABLE public.products
  ADD CONSTRAINT products_quantity_nonnegative
  CHECK (quantity >= 0);

ALTER TABLE public.reservations
  DROP CONSTRAINT IF EXISTS reservations_status_check;
ALTER TABLE public.reservations
  ADD CONSTRAINT reservations_status_check
  CHECK (status IN ('pending', 'delivered', 'cancelled', 'not_collected'));

COMMIT;
