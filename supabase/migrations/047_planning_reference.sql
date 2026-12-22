-- Migration 047 : Planning prévisionnel vs réalisé — référence figée par lot × phase
-- À exécuter dans le SQL Editor de Supabase (ou supabase db push).
--
-- Principe : cette table ne stocke QUE le prévisionnel (la référence). Elle est
-- figée au 1er lot démarré et ne bouge plus ensuite — c'est la base de comparaison.
-- Le réalisé n'est PAS dupliqué ici : il est lu en direct depuis suivi_phases
-- (date_debut / date_phase / statut) au moment de l'affichage.
--
-- Convention projet : RLS activé + 4 policies (select/insert/update/delete) to authenticated.

create table if not exists public.planning_reference (
  id            uuid primary key default gen_random_uuid(),
  semaine       text not null,              -- clé semaine de production (samedi 22h), ex. '2026-S52'
  semaine_debut timestamptz,                -- début de la fenêtre (samedi 22h00)
  ordre_id      bigint references public.ordres_fabrication(id) on delete cascade,
  numero_lot    text,
  produit       text,
  phase         text not null,              -- libellé de phase (même gamme que suivi_phases)
  ordre_phase   int  not null default 0,    -- rang de la phase dans la gamme
  debut_prev    timestamptz not null,       -- début prévu (référence)
  fin_prev      timestamptz not null,       -- fin prévue (référence)
  equipement    text,
  fige          boolean not null default false,  -- true = référence verrouillée, ne bouge plus
  fige_le       timestamptz,                -- instant du gel (= 1er lot démarré)
  source        text not null default 'auto',    -- 'auto' | 'manuel'
  created_at    timestamptz default now(),
  updated_at    timestamptz default now()
);

create unique index if not exists planning_reference_uni
  on public.planning_reference (semaine, ordre_id, phase);
create index if not exists planning_reference_sem
  on public.planning_reference (semaine);

alter table public.planning_reference enable row level security;

-- Policies créées de façon idempotente : relancer la migration ne lève plus
-- d'erreur "policy already exists" (42710).
drop policy if exists "sel" on public.planning_reference;
drop policy if exists "ins" on public.planning_reference;
drop policy if exists "upd" on public.planning_reference;
drop policy if exists "del" on public.planning_reference;

create policy "sel" on public.planning_reference for select to authenticated using (true);
create policy "ins" on public.planning_reference for insert to authenticated with check (true);
create policy "upd" on public.planning_reference for update to authenticated using (true);
create policy "del" on public.planning_reference for delete to authenticated using (true);
