begin;

alter table public.profiles
  add column if not exists purchase_code text not null
    default ('NOK-' || upper(replace(gen_random_uuid()::text, '-', '')));

create unique index if not exists profiles_purchase_code_key
  on public.profiles (purchase_code);

commit;
