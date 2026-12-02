begin;

create sequence if not exists public.client_purchase_code_seq as bigint start with 1;
revoke all on sequence public.client_purchase_code_seq from public, anon, authenticated;

alter table public.profiles
  add column if not exists purchase_code text;

alter table public.profiles
  alter column purchase_code drop default;

drop trigger if exists protect_client_purchase_code on public.profiles;

create or replace function public.generate_client_purchase_code()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
  v_value bigint;
  v_code text;
  v_index integer;
begin
  loop
    v_value := nextval('public.client_purchase_code_seq'::regclass);
    v_code := '';

    for v_index in 1..8 loop
      v_code := substr(v_alphabet, (v_value % 30)::integer + 1, 1) || v_code;
      v_value := v_value / 30;
    end loop;

    if v_value > 0 then
      raise exception using
        message = 'Se agotó el espacio de códigos de compra.',
        errcode = '22003';
    end if;

    v_code := substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4);

    if not exists (
      select 1
      from public.profiles as profile
      where profile.purchase_code = v_code
    ) then
      return v_code;
    end if;
  end loop;
end;
$$;

revoke all on function public.generate_client_purchase_code() from public, anon, authenticated;

do $$
declare
  v_profile record;
  v_code text;
begin
  for v_profile in
    select profile.id, profile.purchase_code
    from public.profiles as profile
    where profile.purchase_code is null
       or profile.purchase_code !~ '^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTVWXYZ23456789]{4}$'
    order by profile.id
  loop
    if v_profile.purchase_code ~ '^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{8}$' then
      v_code := substr(v_profile.purchase_code, 1, 4) || '-' || substr(v_profile.purchase_code, 5, 4);
      if exists (
        select 1
        from public.profiles as profile
        where profile.purchase_code = v_code
          and profile.id <> v_profile.id
      ) then
        v_code := public.generate_client_purchase_code();
      end if;
    else
      v_code := public.generate_client_purchase_code();
    end if;

    update public.profiles
    set purchase_code = v_code
    where id = v_profile.id;
  end loop;
end;
$$;

alter table public.profiles
  alter column purchase_code set not null;

create unique index if not exists profiles_purchase_code_key
  on public.profiles (purchase_code);

alter table public.profiles
  add constraint profiles_purchase_code_format_check
  check (purchase_code ~ '^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTVWXYZ23456789]{4}$');

create or replace function public.protect_client_purchase_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.purchase_code := public.generate_client_purchase_code();
  elsif new.purchase_code is distinct from old.purchase_code then
    raise exception using
      message = 'El código de compra no se puede cambiar.',
      errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.protect_client_purchase_code() from public, anon, authenticated;

create trigger protect_client_purchase_code
  before insert or update of purchase_code on public.profiles
  for each row execute function public.protect_client_purchase_code();

create or replace function public.get_seller_reservation_purchase_codes()
returns table (
  reservation_id uuid,
  purchase_code text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null or not exists (
    select 1
    from public.businesses
    where owner_id = v_user_id
      and status = 'approved'
      and is_approved
  ) then
    raise exception using
      message = 'Solo un negocio aprobado puede consultar los códigos de sus reservas.',
      errcode = '42501';
  end if;

  return query
  select reservation.id, profile.purchase_code
  from public.reservations as reservation
  left join public.profiles as profile
    on profile.id = reservation.customer_id
  where reservation.seller_id = v_user_id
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
  order by reservation.created_at desc;
end;
$$;

revoke all on function public.get_seller_reservation_purchase_codes() from public, anon;
grant execute on function public.get_seller_reservation_purchase_codes() to authenticated;

notify pgrst, 'reload schema';

commit;
