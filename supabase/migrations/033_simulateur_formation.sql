-- =====================================================================
--  033 — Lien scénario de simulateur → formation (habilitation)
--  Un scénario peut être relié à une formation du référentiel. Quand un
--  opérateur réussit le scénario, la compétence est validée (Acquis) dans
--  la matrice de formation (table formation_enregistrements). Idempotent.
-- =====================================================================
alter table public.simulateurs add column if not exists formation_id bigint;
create index if not exists idx_simu_formation on public.simulateurs(formation_id);
