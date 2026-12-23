-- Cantinero: solo migrazione catalogo vini (idempotente).
-- Da eseguire in Supabase SQL Editor se lo schema principale è già presente.

-- Catalogo vini Cantinero (2026-12-23). Idempotente.
-- Seed iniziale: Open Food Facts (ODbL; immagini CC BY-SA, attribuzione in README/app).
-- Il catalogo cresce con le bottiglie confermate dagli utenti tramite learn_wine_catalog.
create extension if not exists pg_trgm;

create table if not exists public.wine_catalog (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  source_id text not null,
  barcode text,
  name text not null,
  producer text not null default '',
  vintage int check (vintage between 1900 and 2100),
  type text not null default 'rosso' check (type in ('rosso','bianco','rosato','spumante','dolce','altro')),
  region text not null default '',
  denomination text not null default '',
  grapes text not null default '',
  format_ml int check (format_ml between 100 and 20000),
  alcohol numeric(4,1) check (alcohol between 0 and 30),
  image_url text,
  source_url text,
  aliases text[] not null default '{}',
  search_text text not null default '',
  quality int not null default 50 check (quality between 0 and 100),
  confirmations int not null default 0 check (confirmations >= 0),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, source_id)
);

-- Se wine_catalog esisteva già con uno schema ridotto, completa le colonne.
alter table public.wine_catalog add column if not exists source text not null default 'cantinero';
alter table public.wine_catalog add column if not exists source_id text not null default '';
alter table public.wine_catalog add column if not exists barcode text;
alter table public.wine_catalog add column if not exists vintage int check (vintage between 1900 and 2100);
alter table public.wine_catalog add column if not exists type text not null default 'rosso' check (type in ('rosso','bianco','rosato','spumante','dolce','altro'));
alter table public.wine_catalog add column if not exists format_ml int check (format_ml between 100 and 20000);
alter table public.wine_catalog add column if not exists alcohol numeric(4,1) check (alcohol between 0 and 30);
alter table public.wine_catalog add column if not exists source_url text;
alter table public.wine_catalog add column if not exists aliases text[] not null default '{}';
alter table public.wine_catalog add column if not exists quality int not null default 50 check (quality between 0 and 100);
alter table public.wine_catalog add column if not exists confirmations int not null default 0 check (confirmations >= 0);
alter table public.wine_catalog add column if not exists created_by uuid references auth.users (id) on delete set null;
-- Indici legacy troppo restrittivi per il catalogo multi-vintage.
drop index if exists public.wine_catalog_name_producer_uidx;
drop index if exists public.wine_catalog_source_uidx;
create unique index if not exists wine_catalog_source_source_id_uidx on public.wine_catalog (source, source_id);
notify pgrst, 'reload schema';


-- Se search_text era una colonna generata (schema legacy), rendila normale:
-- l'app la mantiene aggiornata a ogni import/conferma.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'wine_catalog'
      and column_name = 'search_text' and is_generated = 'ALWAYS'
  ) then
    alter table public.wine_catalog alter column search_text drop expression;
  end if;
end $$;

create unique index if not exists wine_catalog_barcode_uidx
  on public.wine_catalog (barcode) where barcode is not null and barcode <> '';
create index if not exists wine_catalog_search_trgm_idx
  on public.wine_catalog using gin (search_text gin_trgm_ops);
create index if not exists wine_catalog_name_trgm_idx
  on public.wine_catalog using gin (lower(name) gin_trgm_ops);
create index if not exists wine_catalog_producer_trgm_idx
  on public.wine_catalog using gin (lower(producer) gin_trgm_ops);

drop trigger if exists wine_catalog_touch on public.wine_catalog;
create trigger wine_catalog_touch before update on public.wine_catalog
  for each row execute function public.touch_updated_at();

alter table public.wine_catalog enable row level security;
drop policy if exists wine_catalog_read on public.wine_catalog;
create policy wine_catalog_read on public.wine_catalog
  for select to authenticated using (true);
drop policy if exists wine_catalog_insert_own on public.wine_catalog;
create policy wine_catalog_insert_own on public.wine_catalog
  for insert to authenticated with check (created_by = auth.uid());
drop policy if exists wine_catalog_update_own on public.wine_catalog;
create policy wine_catalog_update_own on public.wine_catalog
  for update to authenticated using (created_by = auth.uid()) with check (created_by = auth.uid());
grant select, insert, update, delete on public.wine_catalog to authenticated;

drop function if exists public.search_wine_catalog(text, int);
create or replace function public.search_wine_catalog(query_text text, max_results int default 6)
returns table (
  id uuid, source text, source_id text, barcode text, name text, producer text,
  vintage int, type text, region text, denomination text, grapes text,
  format_ml int, alcohol numeric, image_url text, source_url text,
  aliases text[], quality int, confirmations int, score double precision
)
language sql stable security invoker set search_path = public, extensions as $$
  with q as (
    select lower(regexp_replace(coalesce(query_text, ''), '[^[:alnum:]]+', ' ', 'g')) as text
  ), scored as (
    select c.*,
      greatest(
        similarity(c.search_text, q.text),
        similarity(lower(c.name), q.text),
        similarity(lower(c.producer || ' ' || c.name), q.text),
        case when c.search_text like '%' || replace(trim(q.text), ' ', '%') || '%' then 0.92 else 0 end,
        case when c.barcode = trim(query_text) then 1.0 else 0 end
      ) as match_score
    from public.wine_catalog c cross join q
    where length(trim(q.text)) >= 3
      and (c.search_text % q.text or c.search_text like '%' || split_part(trim(q.text), ' ', 1) || '%' or c.barcode = trim(query_text))
  )
  select id, source, source_id, barcode, name, producer, vintage, type, region,
         denomination, grapes, format_ml, alcohol, image_url, source_url,
         aliases, quality, confirmations,
         least(0.99, match_score + least(0.05, confirmations * 0.01) + quality / 10000.0) as score
  from scored
  where match_score >= 0.22
  order by score desc, confirmations desc, quality desc, name
  limit least(greatest(max_results, 1), 12)
$$;
revoke all on function public.search_wine_catalog(text, int) from public, anon;
grant execute on function public.search_wine_catalog(text, int) to authenticated;

drop function if exists public.learn_wine_catalog(jsonb);
create or replace function public.learn_wine_catalog(payload jsonb)
returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := auth.uid();
  catalog_id uuid;
  payload_source text := coalesce(nullif(payload ->> 'source', ''), 'cantinero');
  payload_source_id text := nullif(payload ->> 'source_id', '');
begin
  if me is null then raise exception 'Autenticazione richiesta'; end if;
  if payload_source_id is null or nullif(payload ->> 'name', '') is null then
    raise exception 'Catalogo: nome e source_id obbligatori';
  end if;

  -- Se il candidato veniva dal catalogo, conferma quella riga invece di duplicarla.
  if payload_source_id like 'catalog:%' then
    begin catalog_id := substring(payload_source_id from 9)::uuid;
    exception when others then catalog_id := null; end;
  end if;

  if catalog_id is not null then
    update public.wine_catalog set
      producer = case when producer = '' then coalesce(payload ->> 'producer', '') else producer end,
      region = case when region = '' then coalesce(payload ->> 'region', '') else region end,
      denomination = case when denomination = '' then coalesce(payload ->> 'denomination', '') else denomination end,
      grapes = case when grapes = '' then coalesce(payload ->> 'grapes', '') else grapes end,
      image_url = coalesce(image_url, nullif(payload ->> 'image_url', '')),
      confirmations = confirmations + 1,
      quality = greatest(quality, least(100, coalesce((payload ->> 'quality')::int, 90)))
    where id = catalog_id
    returning id into catalog_id;
    if catalog_id is not null then return catalog_id; end if;
  end if;

  insert into public.wine_catalog (
    source, source_id, barcode, name, producer, vintage, type, region,
    denomination, grapes, format_ml, alcohol, image_url, source_url,
    aliases, search_text, quality, confirmations, created_by
  ) values (
    payload_source,
    payload_source_id,
    nullif(payload ->> 'barcode', ''),
    payload ->> 'name',
    coalesce(payload ->> 'producer', ''),
    nullif(payload ->> 'vintage', '')::int,
    coalesce(nullif(payload ->> 'type', ''), 'rosso'),
    coalesce(payload ->> 'region', ''),
    coalesce(payload ->> 'denomination', ''),
    coalesce(payload ->> 'grapes', ''),
    nullif(payload ->> 'format_ml', '')::int,
    nullif(payload ->> 'alcohol', '')::numeric,
    nullif(payload ->> 'image_url', ''),
    nullif(payload ->> 'source_url', ''),
    coalesce(array(select jsonb_array_elements_text(coalesce(payload -> 'aliases', '[]'::jsonb))), '{}'),
    coalesce(payload ->> 'search_text', lower(payload ->> 'name')),
    least(100, greatest(0, coalesce((payload ->> 'quality')::int, 90))),
    1,
    me
  )
  on conflict (source, source_id) do update set
    producer = case when public.wine_catalog.producer = '' then excluded.producer else public.wine_catalog.producer end,
    region = case when public.wine_catalog.region = '' then excluded.region else public.wine_catalog.region end,
    denomination = case when public.wine_catalog.denomination = '' then excluded.denomination else public.wine_catalog.denomination end,
    grapes = case when public.wine_catalog.grapes = '' then excluded.grapes else public.wine_catalog.grapes end,
    image_url = coalesce(public.wine_catalog.image_url, excluded.image_url),
    aliases = array(select distinct unnest(public.wine_catalog.aliases || excluded.aliases)),
    search_text = case when length(excluded.search_text) > length(public.wine_catalog.search_text)
                       then excluded.search_text else public.wine_catalog.search_text end,
    quality = greatest(public.wine_catalog.quality, excluded.quality),
    confirmations = public.wine_catalog.confirmations + 1
  returning id into catalog_id;
  return catalog_id;
end $$;
revoke all on function public.learn_wine_catalog(jsonb) from public, anon;
grant execute on function public.learn_wine_catalog(jsonb) to authenticated;
