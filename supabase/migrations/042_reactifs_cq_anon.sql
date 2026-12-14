-- 042_reactifs_cq_anon.sql
-- Accès « anon » (clé publishable, sans login) pour l'application AUTONOME
-- LDM-REACTIFS, sur le même modèle que les autres outils séparés (Pesée…).
-- ⚠️ À exécuter UNIQUEMENT si tu veux que l'app autonome fonctionne sans
--    connexion. Cela rend les deux tables lisibles/modifiables par quiconque
--    dispose de l'URL + de la clé publishable (déjà visible dans les sites
--    déployés). ProdTrack continue d'utiliser l'accès « authenticated ».
--    Si tu préfères une app avec login, n'exécute PAS ce fichier.
-- Idempotent : réexécutable sans risque.

begin;

-- reactifs_cq
drop policy if exists "rcq_anon_select" on public.reactifs_cq;
create policy "rcq_anon_select" on public.reactifs_cq for select to anon using (true);
drop policy if exists "rcq_anon_insert" on public.reactifs_cq;
create policy "rcq_anon_insert" on public.reactifs_cq for insert to anon with check (true);
drop policy if exists "rcq_anon_update" on public.reactifs_cq;
create policy "rcq_anon_update" on public.reactifs_cq for update to anon using (true) with check (true);
drop policy if exists "rcq_anon_delete" on public.reactifs_cq;
create policy "rcq_anon_delete" on public.reactifs_cq for delete to anon using (true);

-- reactifs_mouvements
drop policy if exists "rcqm_anon_select" on public.reactifs_mouvements;
create policy "rcqm_anon_select" on public.reactifs_mouvements for select to anon using (true);
drop policy if exists "rcqm_anon_insert" on public.reactifs_mouvements;
create policy "rcqm_anon_insert" on public.reactifs_mouvements for insert to anon with check (true);
drop policy if exists "rcqm_anon_update" on public.reactifs_mouvements;
create policy "rcqm_anon_update" on public.reactifs_mouvements for update to anon using (true) with check (true);
drop policy if exists "rcqm_anon_delete" on public.reactifs_mouvements;
create policy "rcqm_anon_delete" on public.reactifs_mouvements for delete to anon using (true);

commit;
