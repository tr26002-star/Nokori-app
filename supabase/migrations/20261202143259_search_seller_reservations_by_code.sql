begin;

create or replace function public.search_seller_reservations_by_code(p_code text)
returns table (
  id uuid,
  ticket_code text,
  customer_name text,
  product_name text,
  packs integer,
  pickup_start text,
  pickup_end text,
  status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_code text := upper(regexp_replace(btrim(coalesce(p_code, '')), '^#', ''));
begin
  if v_user_id is null or not exists (
    select 1
    from public.businesses as business
    where business.owner_id = v_user_id
      and business.status = 'approved'
      and business.is_approved
  ) then
    raise exception using
      message = 'Solo un negocio aprobado puede consultar sus reservas.',
      errcode = '42501';
  end if;

  if v_code ~ '^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTVWXYZ23456789]{4}$' then
    return query
    select
      reservation.id,
      reservation.ticket_code,
      reservation.customer_name,
      reservation.product_name,
      reservation.packs,
      reservation.pickup_start,
      reservation.pickup_end,
      reservation.status
    from public.profiles as profile
    join public.reservations as reservation
      on reservation.customer_id = profile.id
    where profile.purchase_code = v_code
      and (
        reservation.seller_id = v_user_id
        or exists (
          select 1
          from public.products as product
          where product.id = reservation.product_id
            and product.seller_id = v_user_id
            and product.business_id in (
              select business.id
              from public.businesses as business
              where business.owner_id = v_user_id
                and business.status = 'approved'
                and business.is_approved
            )
        )
      )
    order by reservation.created_at desc;
  elsif v_code ~ '^[0-9A-F]{8}$' then
    return query
    select
      reservation.id,
      reservation.ticket_code,
      reservation.customer_name,
      reservation.product_name,
      reservation.packs,
      reservation.pickup_start,
      reservation.pickup_end,
      reservation.status
    from public.reservations as reservation
    where reservation.ticket_code = v_code
      and (
        reservation.seller_id = v_user_id
        or exists (
          select 1
          from public.products as product
          where product.id = reservation.product_id
            and product.seller_id = v_user_id
            and product.business_id in (
              select business.id
              from public.businesses as business
              where business.owner_id = v_user_id
                and business.status = 'approved'
                and business.is_approved
            )
        )
      );
  end if;

  return;
end;
$$;

revoke all on function public.search_seller_reservations_by_code(text) from public, anon;
grant execute on function public.search_seller_reservations_by_code(text) to authenticated;

notify pgrst, 'reload schema';

commit;
