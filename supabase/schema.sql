-- Cantinero — schema Supabase (Postgres + Auth + RLS)
-- Da eseguire una volta in Supabase Dashboard → SQL Editor.
-- Modello: ogni utente è proprietario della sua cantina (owner_id = auth.uid()).
-- Gli ospiti "cantiniere" sono righe in cellar_guests con ruolo viewer/editor.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.cellar_guests (
  owner_id uuid not null references auth.users (id) on delete cascade,
  guest_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'viewer' check (role in ('viewer', 'editor')),
  created_at timestamptz not null default now(),
  primary key (owner_id, guest_id),
  check (owner_id <> guest_id)
);

create table if not exists public.wines (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  producer text not null default '',
  vintage int check (vintage between 1900 and 2100),
  type text not null default 'rosso' check (type in ('rosso','bianco','rosato','spumante','dolce','altro')),
  region text not null default '',
  denomination text not null default '',
  grapes text not null default '',
  quantity int not null default 1 check (quantity >= 0),
  format_ml int not null default 750 check (format_ml between 100 and 20000),
  purchase_price_cents int check (purchase_price_cents >= 0),
  estimated_value_cents int check (estimated_value_cents >= 0),
  drink_from int check (drink_from between 1900 and 2100),
  drink_to int check (drink_to between 1900 and 2100),
  location text not null default '',
  pairings text not null default '',
  notes text not null default '',
  label_path text,
  value_checked_at date,
  value_source text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (drink_from is null or drink_to is null or drink_to >= drink_from),
  check (vintage is null or drink_from is null or drink_from >= vintage)
);

create table if not exists public.tastings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  wine_id uuid references public.wines (id) on delete set null,
  wine_name text not null,
  date date not null default current_date,
  score int check (score between 1 and 5),
  visual text not null default '',
  nose text not null default '',
  palate text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.wishlist (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  producer text not null default '',
  vintage int check (vintage between 1900 and 2100),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists wines_owner_idx on public.wines (owner_id);
create index if not exists tastings_owner_idx on public.tastings (owner_id, date desc);
create index if not exists wishlist_owner_idx on public.wishlist (owner_id);

-- updated_at automatico
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
drop trigger if exists wines_touch on public.wines;
create trigger wines_touch before update on public.wines
  for each row execute function public.touch_updated_at();

-- Profilo automatico alla registrazione
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', ''))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Helper RLS: può leggere la cantina di owner? può modificarla?
create or replace function public.can_read_cellar(owner uuid) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select owner = auth.uid()
      or exists (select 1 from public.cellar_guests g
                 where g.owner_id = owner and g.guest_id = auth.uid())
$$;
create or replace function public.can_edit_cellar(owner uuid) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select owner = auth.uid()
      or exists (select 1 from public.cellar_guests g
                 where g.owner_id = owner and g.guest_id = auth.uid() and g.role = 'editor')
$$;

alter table public.profiles enable row level security;
alter table public.cellar_guests enable row level security;
alter table public.wines enable row level security;
alter table public.tastings enable row level security;
alter table public.wishlist enable row level security;

drop policy if exists profiles_own on public.profiles;
create policy profiles_own on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists guests_owner on public.cellar_guests;
create policy guests_owner on public.cellar_guests
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists guests_self_read on public.cellar_guests;
create policy guests_self_read on public.cellar_guests
  for select using (guest_id = auth.uid());

-- Stesse regole per wines / tastings / wishlist
do $$
declare t text;
begin
  foreach t in array array['wines','tastings','wishlist'] loop
    execute format('drop policy if exists %I_read on public.%I', t, t);
    execute format('create policy %I_read on public.%I for select using (public.can_read_cellar(owner_id))', t, t);
    execute format('drop policy if exists %I_write on public.%I', t, t);
    execute format('create policy %I_write on public.%I for insert with check (public.can_edit_cellar(owner_id))', t, t);
    execute format('drop policy if exists %I_update on public.%I', t, t);
    execute format('create policy %I_update on public.%I for update using (public.can_edit_cellar(owner_id)) with check (public.can_edit_cellar(owner_id))', t, t);
    execute format('drop policy if exists %I_delete on public.%I', t, t);
    execute format('create policy %I_delete on public.%I for delete using (owner_id = auth.uid())', t, t);
  end loop;
end $$;

-- Storage foto etichette: bucket privato, path <owner_id>/<file>
insert into storage.buckets (id, name, public)
values ('labels', 'labels', false)
on conflict (id) do nothing;

drop policy if exists labels_read on storage.objects;
create policy labels_read on storage.objects for select
  using (bucket_id = 'labels' and public.can_read_cellar((storage.foldername(name))[1]::uuid));
drop policy if exists labels_write on storage.objects;
create policy labels_write on storage.objects for insert
  with check (bucket_id = 'labels' and public.can_edit_cellar((storage.foldername(name))[1]::uuid));
drop policy if exists labels_delete on storage.objects;
create policy labels_delete on storage.objects for delete
  using (bucket_id = 'labels' and (storage.foldername(name))[1]::uuid = auth.uid());

-- Migrazione 2026-12-22: stato evolutivo AIS, servizio e scheda degustazione ricca.
-- Idempotente: rieseguibile su un database già creato.
alter table public.wines add column if not exists peak_from int check (peak_from between 1900 and 2100);
alter table public.wines add column if not exists peak_to int check (peak_to between 1900 and 2100);
alter table public.wines add column if not exists serving_temp_c text not null default '';
alter table public.wines add column if not exists decant_minutes int check (decant_minutes between 0 and 1440);
alter table public.wines add column if not exists glass text not null default '';
alter table public.wines add column if not exists alcohol numeric(4,1) check (alcohol between 0 and 30);

alter table public.tastings add column if not exists occasion text not null default '';
alter table public.tastings add column if not exists food text not null default '';
alter table public.tastings add column if not exists aromas text[] not null default '{}';
alter table public.tastings add column if not exists evolution text not null default '';
alter table public.tastings add column if not exists readiness text not null default '';
alter table public.tastings add column if not exists balance text not null default '';
alter table public.tastings add column if not exists persistence text not null default '';
alter table public.tastings add column if not exists summary text not null default '';
alter table public.tastings add column if not exists rebuy text not null default '' check (rebuy in ('', 'si', 'forse', 'no'));
alter table public.tastings add column if not exists serving_temp_c text not null default '';
alter table public.tastings add column if not exists decant_minutes int check (decant_minutes between 0 and 1440);

-- Foto bottiglie scontornate: upsert richiede anche update; permessi tabelle.
drop policy if exists labels_update on storage.objects;
create policy labels_update on storage.objects for update
  using (bucket_id = 'labels' and public.can_edit_cellar((storage.foldername(name))[1]::uuid))
  with check (bucket_id = 'labels' and public.can_edit_cellar((storage.foldername(name))[1]::uuid));
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles, public.cellar_guests, public.wines, public.tastings, public.wishlist to authenticated;

-- Invito collaboratore per email (2026-12-23). Idempotente: rieseguire
-- l'intero schema.sql su un database esistente applica solo questa parte.
-- profiles.email serve a mostrare nome/email di proprietari e collaboratori.
alter table public.profiles add column if not exists email text not null default '';
update public.profiles p set email = coalesce(u.email, '')
  from auth.users u where u.id = p.id and p.email = '';
insert into public.profiles (id, display_name, email)
  select u.id, coalesce(u.raw_user_meta_data ->> 'display_name', ''), coalesce(u.email, '')
  from auth.users u on conflict (id) do nothing;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  insert into public.profiles (id, display_name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', ''), coalesce(new.email, ''))
  on conflict (id) do update set email = excluded.email;
  return new;
end $$;

-- Profilo leggibile da chi condivide una cantina (proprietario <-> ospite).
drop policy if exists profiles_shared_read on public.profiles;
create policy profiles_shared_read on public.profiles for select
  using (exists (select 1 from public.cellar_guests g
                 where (g.owner_id = profiles.id and g.guest_id = auth.uid())
                    or (g.guest_id = profiles.id and g.owner_id = auth.uid())));

create table if not exists public.cellar_invites (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  email text not null check (email = lower(email) and email like '%@%.%'),
  role text not null default 'viewer' check (role in ('viewer', 'editor')),
  created_at timestamptz not null default now(),
  unique (owner_id, email)
);
-- Tabella inviti legacy con colonne diverse: completa senza perdere righe.
alter table public.cellar_invites add column if not exists owner_id uuid references auth.users (id) on delete cascade;
alter table public.cellar_invites add column if not exists email text;
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='cellar_invites' and column_name='invited_email') then
    update public.cellar_invites set email = lower(invited_email) where email is null and invited_email is not null;
  end if;
end $$;
alter table public.cellar_invites add column if not exists role text not null default 'viewer' check (role in ('viewer', 'editor'));
create unique index if not exists cellar_invites_owner_email_uidx on public.cellar_invites (owner_id, email);
alter table public.cellar_invites enable row level security;
drop policy if exists invites_owner on public.cellar_invites;
create policy invites_owner on public.cellar_invites
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists invites_invitee_read on public.cellar_invites;
create policy invites_invitee_read on public.cellar_invites for select
  using (email = lower(coalesce(auth.jwt() ->> 'email', '')));
grant select, insert, update, delete on public.cellar_invites to authenticated;

-- Al login: converte gli inviti per la propria email in collaborazioni.
create or replace function public.claim_cellar_invites() returns integer
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := auth.uid();
  my_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  claimed integer;
begin
  if me is null or my_email = '' then return 0; end if;
  insert into public.cellar_guests (owner_id, guest_id, role)
    select owner_id, me, role from public.cellar_invites
    where email = my_email and owner_id <> me
  on conflict (owner_id, guest_id) do update set role = excluded.role;
  get diagnostics claimed = row_count;
  delete from public.cellar_invites where email = my_email;
  return claimed;
end $$;
revoke all on function public.claim_cellar_invites() from public, anon;
grant execute on function public.claim_cellar_invites() to authenticated;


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
