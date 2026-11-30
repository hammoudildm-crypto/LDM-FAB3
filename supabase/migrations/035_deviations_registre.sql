-- =====================================================================
--  035 — Déviations : alignement sur le registre DN (en-tête réel)
--  Ajoute les colonnes du registre de déviations utilisé au site
--  (identification, détection, classification, investigation, clôture,
--  recommandation DT / CAPA). Idempotent.
-- =====================================================================
alter table public.deviations add column if not exists etape_actuelle         text;
alter table public.deviations add column if not exists date_decouverte         date;
alter table public.deviations add column if not exists date_occurrence         date;
alter table public.deviations add column if not exists date_enregistrement     date;
alter table public.deviations add column if not exists originateur             text;
alter table public.deviations add column if not exists service_detecteur       text;
alter table public.deviations add column if not exists gamme                   text;
alter table public.deviations add column if not exists produit                 text;
alter table public.deviations add column if not exists numero_lot              text;
alter table public.deviations add column if not exists fournisseur             text;
alter table public.deviations add column if not exists recurrence_prelim       text;
alter table public.deviations add column if not exists criticite_initiale      text;
alter table public.deviations add column if not exists investigateur           text;
alter table public.deviations add column if not exists departement             text;
alter table public.deviations add column if not exists coordinateur_aq         text;
alter table public.deviations add column if not exists date_limite_cloture     date;
alter table public.deviations add column if not exists date_cloture_effective  date;
alter table public.deviations add column if not exists categorie_root_cause    text;
alter table public.deviations add column if not exists criticite_finale        text;
alter table public.deviations add column if not exists recurrence_finale       text;
alter table public.deviations add column if not exists extension_due_date      text;
alter table public.deviations add column if not exists observation             text;
alter table public.deviations add column if not exists recommandateur_dt       text;
alter table public.deviations add column if not exists date_recommandation_dt  date;
