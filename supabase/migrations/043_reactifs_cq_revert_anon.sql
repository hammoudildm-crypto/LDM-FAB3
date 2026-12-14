-- 043_reactifs_cq_revert_anon.sql
-- Referme l'accès « anon » ouvert par la migration 042 : l'application autonome
-- LDM-REACTIFS passe en mode AVEC connexion (login Supabase), donc l'accès
-- anonyme n'est plus nécessaire et ne doit plus être ouvert.
-- Après cette migration, les deux tables ne sont accessibles qu'aux utilisateurs
-- authentifiés (policies « to authenticated » des migrations 040 / 041).
-- À exécuter UNIQUEMENT si tu as lancé la 042 et que tu veux une app avec login.
-- Idempotent : réexécutable sans risque.

begin;

drop policy if exists "rcq_anon_select"  on public.reactifs_cq;
drop policy if exists "rcq_anon_insert"  on public.reactifs_cq;
drop policy if exists "rcq_anon_update"  on public.reactifs_cq;
drop policy if exists "rcq_anon_delete"  on public.reactifs_cq;

drop policy if exists "rcqm_anon_select" on public.reactifs_mouvements;
drop policy if exists "rcqm_anon_insert" on public.reactifs_mouvements;
drop policy if exists "rcqm_anon_update" on public.reactifs_mouvements;
drop policy if exists "rcqm_anon_delete" on public.reactifs_mouvements;

commit;
