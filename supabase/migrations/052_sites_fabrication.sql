-- Migration 052 : Table de référence des sites de fabrication
--
-- Remplace la liste hardcodée SITES_FAB côté front. Gérable depuis la page
-- Référentiels (section Sites de fabrication) : ajout, modification, suppression.
-- Chaque produit référence un site par son champ `code` (ex : 'seche', 'semi',
-- 'hormonal', 'otc', 'cephalosporine', ...).
--
-- Si la table n'est pas créée, le front retombe sur la liste hardcodée
-- (compatibilité : seche, semi, hormonal, otc).

create table if not exists public.sites_fabrication (
  code        text primary key,         -- identifiant stable : 'seche', 'semi', 'hormonal', 'otc', ...
  nom         text not null,            -- nom affiché : 'Forme sèche', 'Semi-solide', ...
  icone       text,                     -- emoji affiché devant le nom (optionnel)
  couleur     text,                     -- couleur hex (#rrggbb) pour pastille/bordure
  ordre       integer default 100,      -- ordre d'affichage (plus petit = en premier)
  actif       boolean default true,     -- false = masqué partout
  cree_le     timestamptz default now(),
  modifie_le  timestamptz default now()
);

-- Trigger pour mettre à jour modifie_le automatiquement
create or replace function public.sites_fabrication_touch() returns trigger as $$
begin
  new.modifie_le := now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_sites_fabrication_touch on public.sites_fabrication;
create trigger trg_sites_fabrication_touch
  before update on public.sites_fabrication
  for each row execute function public.sites_fabrication_touch();

-- Pré-remplissage avec les 4 sites existants (upsert : ne casse pas une DB déjà peuplée)
insert into public.sites_fabrication (code, nom, icone, couleur, ordre, actif) values
  ('seche',    'Forme sèche',  '💊', '#0d9488', 10, true),
  ('semi',     'Semi-solide',  '🧴', '#f59e0b', 20, true),
  ('hormonal', 'Hormonal',     '⚛',  '#8b5cf6', 30, true),
  ('otc',      'OTC',          '🏪', '#0ea5e9', 40, true)
on conflict (code) do nothing;

-- RLS : lecture publique, écriture réservée aux utilisateurs authentifiés
alter table public.sites_fabrication enable row level security;

drop policy if exists sites_fabrication_read on public.sites_fabrication;
create policy sites_fabrication_read on public.sites_fabrication
  for select using (true);

drop policy if exists sites_fabrication_write on public.sites_fabrication;
create policy sites_fabrication_write on public.sites_fabrication
  for all using (auth.role() is not null) with check (auth.role() is not null);
