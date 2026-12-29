-- Migration 051 : champ `site` sur produits (configuration manuelle du site de
-- fabrication — remplace la détection automatique dans le Plan directeur).
-- À exécuter dans le SQL Editor de Supabase.
--
-- Valeurs possibles : 'seche' | 'semi' | 'hormonal' | 'otc' | NULL (non renseigné)

alter table public.produits add column if not exists site text;

-- Pré-remplissage à partir du champ `hormonal` existant (les produits marqués
-- hormonaux récupèrent automatiquement site='hormonal'). À ajuster ensuite dans
-- Référentiels → Produits.
update public.produits set site = 'hormonal'
where (site is null or site = '') and hormonal = true;

comment on column public.produits.site is
  'Site de fabrication : seche | semi | hormonal | otc (null = non renseigné).';
