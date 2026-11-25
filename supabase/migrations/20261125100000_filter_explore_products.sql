create or replace function public.get_nearby_products(
  p_lat double precision,
  p_lng double precision,
  p_radius_km double precision default 3
)
returns table (
  id uuid,
  seller_id uuid,
  business_id uuid,
  name text,
  description text,
  category text,
  price numeric,
  quantity integer,
  pickup_start text,
  pickup_end text,
  seller_name text,
  image_url text,
  is_published boolean,
  created_at timestamptz,
  business_name text,
  business_address text,
  business_latitude double precision,
  business_longitude double precision,
  business_avatar_url text,
  distance_km double precision
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception using message = 'Inicia sesión para consultar ofertas cercanas.', errcode = '42501';
  end if;
  if p_lat is null or p_lat not between -90 and 90
    or p_lng is null or p_lng not between -180 and 180 then
    raise exception using message = 'La ubicación recibida no es válida.', errcode = '22023';
  end if;
  if p_radius_km is null or p_radius_km not in (2, 3, 5) then
    raise exception using message = 'El radio debe ser de 2, 3 o 5 kilómetros.', errcode = '22023';
  end if;

  return query
  select *
  from (
    select distinct on (product.id)
      product.id,
      product.seller_id,
      product.business_id,
      product.name,
      product.description,
      product.category,
      pricing.client_price,
      product.quantity,
      product.pickup_start,
      product.pickup_end,
      business.name,
      product.image_url,
      product.is_published,
      product.created_at,
      business.name,
      business.address,
      business.latitude,
      business.longitude,
      coalesce(business.avatar_url, business.photo_url),
      location.distance_km
    from public.products as product
    join public.businesses as business
      on business.id = product.business_id
     and business.owner_id = product.seller_id
     and business.status = 'approved'
     and business.is_approved
    cross join lateral public.get_nokory_pricing(product.price) as pricing
    cross join lateral (
      select 6371 * 2 * asin(sqrt(least(
        1.0,
        greatest(
          0.0,
          power(sin(radians(business.latitude - p_lat) / 2), 2)
          + cos(radians(p_lat)) * cos(radians(business.latitude))
          * power(sin(radians(business.longitude - p_lng) / 2), 2)
        )
      ))) as distance_km
    ) as location
    where product.is_published
      and product.quantity > 0
      and nullif(trim(business.address), '') is not null
      and business.latitude is not null
      and business.longitude is not null
      and location.distance_km <= p_radius_km
      and (product.created_at at time zone 'America/El_Salvador')::date
        = (now() at time zone 'America/El_Salvador')::date
      and case
        when product.pickup_end ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$'
        then product.pickup_end::time > (now() at time zone 'America/El_Salvador')::time
        else false
      end
    order by product.id, location.distance_km asc, product.created_at desc
  ) as unique_products
  order by unique_products.distance_km asc, unique_products.created_at desc;
end;
$$;

revoke all on function public.get_nearby_products(double precision, double precision, double precision) from public, anon;
grant execute on function public.get_nearby_products(double precision, double precision, double precision) to authenticated;
