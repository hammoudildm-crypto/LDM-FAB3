-- Migration 048 : suppression d'un compte depuis Habilitations (admin uniquement)
-- À exécuter dans le SQL Editor de Supabase.
--
-- Même modèle de sécurité que definir_actif / lister_utilisateurs :
--   SECURITY DEFINER + contrôle public.mon_role() = 'admin'.
-- Supprime le profil puis l'utilisateur auth → le compte ne peut plus se connecter.
-- Interdit de supprimer son propre compte (garde-fou serveur, en plus de l'UI).
-- Les données déjà saisies par ce compte ne sont pas effacées.

create or replace function public.supprimer_utilisateur(p_user_id uuid, p_email text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if public.mon_role() <> 'admin' then
    raise exception 'Réservé aux administrateurs.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Vous ne pouvez pas supprimer votre propre compte.';
  end if;

  delete from public.profils where user_id = p_user_id;
  delete from auth.users   where id = p_user_id;
end;
$function$;

grant execute on function public.supprimer_utilisateur(uuid, text) to authenticated;
