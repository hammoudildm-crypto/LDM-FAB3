-- 046_ddl_circuit.sql
-- Circuit du dossier de lot : suivi d'un dossier de sa réception (vierge) à l'archivage,
-- avec allers-retours Fabrication ↔ AQ, et journal d'audit complet.
--
-- Étapes (etape) : recu → verif_fab → aq_verif → rectif_fab → aq_archivage → archive
-- Les vérifs Fab (ddl_verifie / ddl_date_verification) et AQ (ddl_aq_verifie / ddl_aq_date_verification)
-- déjà présentes sur ordres_fabrication alimentent la frise — pas de double saisie.
-- Idempotent : réexécutable sans risque.

begin;

-- État courant du circuit, une ligne par lot (ordre de fabrication)
create table if not exists public.ddl_circuit (
  ordre_id          bigint primary key,                 -- = ordres_fabrication.id
  etape             text   not null default 'recu',     -- recu|verif_fab|aq_verif|rectif_fab|aq_archivage|archive
  date_entree_etape timestamptz not null default now(), -- entrée dans l'étape courante (vieillissement)
  date_reception    timestamptz,                        -- réception du dossier vierge
  receptionne_par   text,
  nb_rectifs        int    not null default 0,          -- nombre d'allers-retours de rectification
  updated_at        timestamptz not null default now()
);

-- Journal d'audit : chaque passage d'étape
create table if not exists public.ddl_circuit_log (
  id         bigserial primary key,
  ordre_id   bigint not null,
  action     text   not null,                 -- reception|prise_verif|envoi_aq|retour_rectif|renvoi_aq|archivage
  de_etape   text,
  vers_etape text,
  date_evt   timestamptz not null default now(),
  agent      text,
  note       text
);
create index if not exists ddl_circuit_log_ordre_idx on public.ddl_circuit_log(ordre_id);
create index if not exists ddl_circuit_log_date_idx  on public.ddl_circuit_log(date_evt);

alter table public.ddl_circuit     enable row level security;
alter table public.ddl_circuit_log enable row level security;

do $$
declare t text;
begin
  foreach t in array array['ddl_circuit','ddl_circuit_log'] loop
    execute format('drop policy if exists "%1$s_sel" on public.%1$s', t);
    execute format('create policy "%1$s_sel" on public.%1$s for select to authenticated using (true)', t);
    execute format('drop policy if exists "%1$s_ins" on public.%1$s', t);
    execute format('create policy "%1$s_ins" on public.%1$s for insert to authenticated with check (true)', t);
    execute format('drop policy if exists "%1$s_upd" on public.%1$s', t);
    execute format('create policy "%1$s_upd" on public.%1$s for update to authenticated using (true) with check (true)', t);
    execute format('drop policy if exists "%1$s_del" on public.%1$s', t);
    execute format('create policy "%1$s_del" on public.%1$s for delete to authenticated using (true)', t);
  end loop;
end $$;

commit;
