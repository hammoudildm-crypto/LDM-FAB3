-- =====================================================================
--  034 — Vidéos de formation pour les simulateurs
--  Une vidéo d'introduction par scénario + une vidéo par étape (phase).
--  L'URL peut être YouTube, Vimeo ou un lien direct (MP4/WebM, p.ex.
--  Supabase Storage public ou intranet). Idempotent.
-- =====================================================================
alter table public.simulateurs       add column if not exists video_url text;
alter table public.simulateur_etapes add column if not exists video_url text;
