-- Migration 017 : Parc d'équipements — enrichissement de la fiche équipement
-- Ajoute les informations d'identité, techniques et d'implantation GMP sur
-- chaque équipement (table equipements). Les onglets Personnel / Maintenance /
-- Qualification s'appuieront sur les systèmes existants (Formation, TPM) et
-- sur des tables dédiées ajoutées dans les phases suivantes.
-- À exécuter dans Supabase SQL Editor.

alter table public.equipements
  -- Identification / constructeur
  add column if not exists fabricant text,
  add column if not exists modele text,
  add column if not exists num_serie text,
  add column if not exists num_inventaire text,
  add column if not exists annee_service int,
  add column if not exists date_mise_service date,
  add column if not exists fournisseur text,
  -- Caractéristiques techniques
  add column if not exists capacite_nominale text,
  add column if not exists dimensions text,
  add column if not exists poids_kg numeric,
  add column if not exists puissance_kw numeric,
  add column if not exists utilites text,
  add column if not exists vitesse_max text,
  add column if not exists plage_fonctionnement text,
  add column if not exists formats_compatibles text,
  -- Implantation / GMP
  add column if not exists zone_classe text,
  add column if not exists salle text,
  add column if not exists statut text default 'en_service',
  add column if not exists criticite text,
  -- Médias / documents
  add column if not exists photo_url text,
  add column if not exists plan_url text,
  -- Divers
  add column if not exists observations text;

comment on column public.equipements.statut is 'en_service | arret | maintenance | qualification | reforme';
comment on column public.equipements.criticite is 'critique | majeur | mineur';
comment on column public.equipements.utilites is 'Utilités requises : air comprimé, eau purifiée, vapeur, vide, azote…';
