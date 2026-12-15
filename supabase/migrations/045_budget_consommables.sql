-- 045_budget_consommables.sql
-- Budget annuel alloué pour les consommables (onglet Budget de Gestion des consommables).
-- Une ligne par année, montant en DA. Le reste (valeur du stock, achats, consommation,
-- valeur engagée des commandes) est déjà calculé dans le module à partir du prix unitaire.
-- Idempotent : réexécutable sans risque.

begin;

create table if not exists public.budget_consommables (
  annee      int  primary key,              -- ex. 2026
  montant    numeric not null default 0,    -- budget alloué pour l'année (DA)
  devise     text    not null default 'DA',
  updated_at timestamptz not null default now()
);

alter table public.budget_consommables enable row level security;

drop policy if exists "bcons_select" on public.budget_consommables;
create policy "bcons_select" on public.budget_consommables for select to authenticated using (true);
drop policy if exists "bcons_insert" on public.budget_consommables;
create policy "bcons_insert" on public.budget_consommables for insert to authenticated with check (true);
drop policy if exists "bcons_update" on public.budget_consommables;
create policy "bcons_update" on public.budget_consommables for update to authenticated using (true) with check (true);
drop policy if exists "bcons_delete" on public.budget_consommables;
create policy "bcons_delete" on public.budget_consommables for delete to authenticated using (true);

commit;
