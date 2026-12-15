-- 044_reactifs_budget.sql
-- Suivi budget des réactifs du contrôle qualité :
--   * prix unitaire courant du réactif (reactifs_cq.prix_unitaire, en DA)
--   * prix d'achat figé sur chaque mouvement (reactifs_mouvements.prix_unitaire)
--     - sur une Entrée  : prix d'achat saisi (met aussi à jour le prix courant du réactif)
--     - sur une Sortie / Rebut : photo du prix courant au moment du mouvement
--   * budget annuel alloué (reactifs_budget), une ligne par année, en DA
-- Idempotent : réexécutable sans risque.

begin;

-- 1) Prix unitaire courant du réactif (DA par unité de stock)
alter table public.reactifs_cq        add column if not exists prix_unitaire numeric;

-- 2) Prix unitaire figé sur le mouvement (valorisation achats / consommation)
alter table public.reactifs_mouvements add column if not exists prix_unitaire numeric;

-- 3) Budget annuel alloué
create table if not exists public.reactifs_budget (
  annee      int  primary key,                 -- ex. 2026
  montant    numeric not null default 0,       -- budget alloué pour l'année (DA)
  devise     text    not null default 'DA',
  updated_at timestamptz not null default now()
);

alter table public.reactifs_budget enable row level security;

drop policy if exists "rcqb_select" on public.reactifs_budget;
create policy "rcqb_select" on public.reactifs_budget for select to authenticated using (true);
drop policy if exists "rcqb_insert" on public.reactifs_budget;
create policy "rcqb_insert" on public.reactifs_budget for insert to authenticated with check (true);
drop policy if exists "rcqb_update" on public.reactifs_budget;
create policy "rcqb_update" on public.reactifs_budget for update to authenticated using (true) with check (true);
drop policy if exists "rcqb_delete" on public.reactifs_budget;
create policy "rcqb_delete" on public.reactifs_budget for delete to authenticated using (true);

commit;
