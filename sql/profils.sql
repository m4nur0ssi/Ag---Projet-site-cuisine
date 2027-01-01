-- « Mon profil » : pseudo + avatar (emoji ou photo) de chaque membre.
-- À coller UNE FOIS dans Supabase > SQL Editor (on peut le recoller sans risque).
-- À exécuter AVANT sql/recettes-envoyees.sql (ou après : l'ordre ne casse rien, mais
-- les envois n'utilisent le pseudo qu'une fois cette table créée).
--
-- La connexion reste toujours l'adresse Gmail : le profil ne sert qu'à l'AFFICHAGE
-- (« Reçu de la part de … », avatar en haut de l'écran).

create table if not exists public.profils (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pseudo text,          -- 2 à 24 caractères ; vide = on affiche le nom Google
  emoji text,           -- avatar emoji (exclusif avec la photo)
  avatar_url text,      -- photo choisie (bucket public « cooking-photos », dossier <uid>/)
  updated_at timestamptz not null default now()
);

alter table public.profils enable row level security;
-- Chacun ne voit et ne modifie QUE son propre profil. Les autres ne lisent rien
-- directement : le nom et l'avatar d'un expéditeur sont copiés dans chaque envoi.
drop policy if exists "profil lecture" on public.profils;
create policy "profil lecture" on public.profils
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "profil ecriture" on public.profils;
create policy "profil ecriture" on public.profils
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "profil maj" on public.profils;
create policy "profil maj" on public.profils
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "profil suppression" on public.profils;
create policy "profil suppression" on public.profils
  for delete to authenticated using (user_id = auth.uid());

-- Enregistrer mon profil. Met aussi à jour les recettes que j'ai DÉJÀ envoyées et que
-- personne n'a encore acceptées : le nouveau pseudo s'y affiche tout de suite.
-- Passer des valeurs vides (null) « passe » l'invitation sans rien choisir.
create or replace function public.enregistrer_profil(pseudo text, emoji text, avatar text) returns void
language plpgsql security definer set search_path = public as $$
declare p text := nullif(left(trim(coalesce(pseudo, '')), 24), '');
        e text := nullif(left(trim(coalesce(emoji, '')), 16), '');
        a text := nullif(left(trim(coalesce(avatar, '')), 500), '');
        nom text;
begin
  if auth.uid() is null then raise exception 'connexion requise'; end if;
  if p is not null and char_length(p) < 2 then raise exception 'pseudo trop court'; end if;
  -- Une photo OU un emoji, pas les deux. Une adresse d'avatar ne peut être que la nôtre.
  if a is not null and a !~ '^https://[^ ]+$' then a := null; end if;
  if a is not null then e := null; end if;

  insert into profils (user_id, pseudo, emoji, avatar_url, updated_at)
    values (auth.uid(), p, e, a, now())
  on conflict (user_id) do update
    set pseudo = excluded.pseudo, emoji = excluded.emoji, avatar_url = excluded.avatar_url, updated_at = now();

  select coalesce(p,
                  nullif(u.raw_user_meta_data->>'full_name', ''),
                  nullif(u.raw_user_meta_data->>'name', ''),
                  split_part(u.email, '@', 1))
    into nom from auth.users u where u.id = auth.uid();
  -- Colonne ajoutée par sql/recettes-envoyees.sql : si elle n'existe pas encore, on ne fait rien.
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'recettes_envoyees' and column_name = 'de_avatar') then
    update recettes_envoyees set de_nom = left(coalesce(nom, 'Un ami'), 60), de_avatar = coalesce(a, e)
      where expediteur = auth.uid();
  end if;
end $$;

revoke all on function public.enregistrer_profil(text, text, text) from public, anon;
grant execute on function public.enregistrer_profil(text, text, text) to authenticated;
