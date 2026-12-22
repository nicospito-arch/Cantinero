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
language plpgsql security definer set search_path = public as $$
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
language sql stable security definer set search_path = public as $$
  select owner = auth.uid()
      or exists (select 1 from public.cellar_guests g
                 where g.owner_id = owner and g.guest_id = auth.uid())
$$;
create or replace function public.can_edit_cellar(owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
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
language plpgsql security definer set search_path = public as $$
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
language plpgsql security definer set search_path = public as $$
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
