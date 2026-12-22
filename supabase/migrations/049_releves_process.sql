-- Migration 049 : Relevés des paramètres en cours de process (type dossier de lot)
-- À exécuter dans le SQL Editor de Supabase.
--
-- Une ligne = une mesure : soit un relevé horodaté (séchage/refroidissement,
-- chaque 5 min), soit une valeur ponctuelle (calibrage, IPC). Les lignes de
-- méta (opérateur, vérificateur, heures) utilisent un parametre réservé
-- préfixé par « __ ». Conformité calculée à la saisie.

create table if not exists public.releves_process (
  id          uuid primary key default gen_random_uuid(),
  of_id       bigint references public.ordres_fabrication(id) on delete cascade,
  numero_lot  text,
  produit_id  bigint,
  phase       text not null,          -- ex. 'Granulation, Séchage et Calibrage'
  etape       text not null,          -- 'Séchage' | 'IPC humidité' | 'Refroidissement' | 'Calibrage'
  parametre   text not null,          -- nom du paramètre, ou '__operateur' / '__verificateur' / '__debut' / '__fin'
  unite       text,
  date_etape  date,                   -- date de l'étape (production)
  heure       text,                   -- heure du relevé 'HH:MM' (périodique) ; null pour ponctuel/méta
  valeur      numeric,                -- valeur numérique
  valeur_txt  text,                   -- valeur non numérique (Oui/Non, NA, heure, nom…)
  conforme    boolean,                -- vrai/faux/null (non applicable)
  ordre       int not null default 0, -- ordre d'affichage du paramètre
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

create index if not exists releves_process_of on public.releves_process (of_id);
create index if not exists releves_process_lot on public.releves_process (numero_lot);

alter table public.releves_process enable row level security;
drop policy if exists "sel" on public.releves_process;
drop policy if exists "ins" on public.releves_process;
drop policy if exists "upd" on public.releves_process;
drop policy if exists "del" on public.releves_process;
create policy "sel" on public.releves_process for select to authenticated using (true);
create policy "ins" on public.releves_process for insert to authenticated with check (true);
create policy "upd" on public.releves_process for update to authenticated using (true);
create policy "del" on public.releves_process for delete to authenticated using (true);
