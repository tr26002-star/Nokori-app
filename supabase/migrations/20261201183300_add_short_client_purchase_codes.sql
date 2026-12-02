begin;

create sequence if not exists public.client_purchase_code_seq as bigint start with 1;
revoke all on sequence public.client_purchase_code_seq from public, anon, authenticated;

alter table public.profiles
  add column if not exists purchase_code text;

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

alter table public.profiles
  alter column purchase_code drop default;

drop trigger if exists protect_client_purchase_code on public.profiles;

update public.profiles
set purchase_code = public.generate_client_purchase_code()
where purchase_code is null
   or purchase_code !~ '^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{8}$';

alter table public.profiles
  alter column purchase_code set not null;

create unique index if not exists profiles_purchase_code_key
  on public.profiles (purchase_code);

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

commit;
