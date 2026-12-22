-- Migration 050 : Paramètres / tests de process personnalisés
-- À exécuter dans le SQL Editor de Supabase.
--
-- Chaque ligne = un test ajouté par l'utilisateur à une phase (ex. Friabilité
-- toutes les 2 h). Fusionné avec le modèle intégré dans le Relevé des paramètres
-- et l'Instruction de Fabrication.

create table if not exists public.releves_parametres (
  id            uuid primary key default gen_random_uuid(),
  phase         text not null,            -- clé de phase : granulation_sechage, tamisage_melange, compression…
  etape         text not null,            -- nom de l'étape (existante → ajout ; sinon → nouvelle étape)
  parametre     text not null,            -- nom du test / paramètre
  unite         text,
  type_consigne text not null default 'cible',  -- plage | max | min | cible | bool | eq
  vmin          numeric,
  vmax          numeric,
  cible         numeric,
  valeur_txt    text,                     -- valeur attendue (eq)
  consigne_txt  text,                     -- consigne affichée (calculée à la saisie)
  periodique    boolean not null default false,
  intervalle    int,                      -- minutes entre relevés si périodique
  ordre         int not null default 0,
  actif         boolean not null default true,
  created_at    timestamptz default now()
);

create index if not exists releves_parametres_phase on public.releves_parametres (phase);

alter table public.releves_parametres enable row level security;
drop policy if exists "sel" on public.releves_parametres;
drop policy if exists "ins" on public.releves_parametres;
drop policy if exists "upd" on public.releves_parametres;
drop policy if exists "del" on public.releves_parametres;
create policy "sel" on public.releves_parametres for select to authenticated using (true);
create policy "ins" on public.releves_parametres for insert to authenticated with check (true);
create policy "upd" on public.releves_parametres for update to authenticated using (true);
create policy "del" on public.releves_parametres for delete to authenticated using (true);
