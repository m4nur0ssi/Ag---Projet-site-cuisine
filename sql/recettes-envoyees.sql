-- « Envoyer une recette à quelqu'un » : à coller UNE FOIS dans Supabase > SQL Editor
-- (on peut le recoller sans risque : il met à niveau une version précédente).
-- Principe : on envoie UNE COPIE de sa recette à une adresse. Si la personne a un
-- compte, elle la reçoit dans « Mes recettes > Reçues » avec une pastille. Sinon la
-- recette l'attend, un e-mail l'invite à se connecter, et la pastille apparaît à sa
-- première connexion. Personne d'autre ne peut la lire.

create table if not exists public.recettes_envoyees (
  id uuid primary key default gen_random_uuid(),
  expediteur uuid not null references auth.users(id) on delete cascade,
  -- Vide tant que la personne n'a pas de compte : la recette l'attend, et elle
  -- lui est rattachée à sa première connexion (voir nb_recettes_recues).
  destinataire uuid references auth.users(id) on delete cascade,
  adresse text not null default '',
  de_nom text not null,
  recipe jsonb not null,
  lue boolean not null default false,
  mail_envoye boolean not null default false,
  created_at timestamptz not null default now()
);
-- Si une première version de la table existe déjà, on la met à niveau.
alter table public.recettes_envoyees add column if not exists adresse text not null default '';
alter table public.recettes_envoyees add column if not exists mail_envoye boolean not null default false;
-- Avatar de l'expéditeur : un emoji, ou l'adresse de sa photo (voir sql/profils.sql).
alter table public.recettes_envoyees add column if not exists de_avatar text;
alter table public.recettes_envoyees alter column destinataire drop not null;
create index if not exists recettes_envoyees_dest on public.recettes_envoyees (destinataire, lue);
create index if not exists recettes_envoyees_attente on public.recettes_envoyees (adresse) where destinataire is null;

alter table public.recettes_envoyees enable row level security;
-- Le destinataire lit et supprime ses réceptions. L'expéditeur n'a aucun accès
-- direct : l'envoi passe par la fonction ci-dessous, qui fait les vérifications.
drop policy if exists "reception lecture" on public.recettes_envoyees;
create policy "reception lecture" on public.recettes_envoyees
  for select to authenticated using (destinataire = auth.uid());
drop policy if exists "reception suppression" on public.recettes_envoyees;
create policy "reception suppression" on public.recettes_envoyees
  for delete to authenticated using (destinataire = auth.uid());

-- Envoyer une de MES recettes à une adresse.
--   • la personne a un compte  -> 'envoyee' : la pastille apparaît chez elle ;
--   • elle n'en a pas          -> 'invitee' : la recette l'attend, et le site lui
--     envoie un e-mail (route /api/inviter-recette) avec le lien pour se connecter.
-- Autres réponses : 'adresse' | 'toi' | 'deja' | 'introuvable' | 'limite'.
drop function if exists public.envoyer_recette(text, uuid);
create function public.envoyer_recette(courriel text, recette uuid) returns text
language plpgsql security definer set search_path = public as $$
declare cible uuid; fiche jsonb; nom text; pseudo_ text; avatar_ text; mail text := lower(trim(coalesce(courriel, '')));
begin
  if auth.uid() is null then raise exception 'connexion requise'; end if;
  if position('@' in mail) < 2 or char_length(mail) > 200 then return 'adresse'; end if;

  -- 20 envois par jour au plus : pas de liste d'adresses testées en boucle, pas de spam.
  if (select count(*) from recettes_envoyees
      where expediteur = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    return 'limite';
  end if;

  select r.recipe into fiche from user_recipes r
    where r.id = recette and r.user_id = auth.uid() and r.statut = 'prete';
  if fiche is null then return 'introuvable'; end if;

  select u.id into cible from auth.users u where lower(u.email) = mail limit 1;
  if cible = auth.uid() then return 'toi'; end if;

  -- Même recette déjà envoyée et pas encore lue : on ne double pas la pastille.
  if exists (select 1 from recettes_envoyees e
             where e.expediteur = auth.uid() and e.adresse = mail
               and e.lue = false and e.recipe->>'title' = fiche->>'title') then
    return 'deja';
  end if;

  -- Le nom affiché : le PSEUDO du profil, sinon le nom Google, sinon le début de l'adresse.
  -- (On ne montre jamais l'adresse complète.)
  begin
    select pr.pseudo, coalesce(pr.avatar_url, pr.emoji) into pseudo_, avatar_ from profils pr where pr.user_id = auth.uid();
  exception when undefined_table then pseudo_ := null; avatar_ := null;
  end;
  select coalesce(pseudo_,
                  nullif(u.raw_user_meta_data->>'full_name', ''),
                  nullif(u.raw_user_meta_data->>'name', ''),
                  split_part(u.email, '@', 1))
    into nom from auth.users u where u.id = auth.uid();

  -- Les attentes de plus d'un mois sont jetées.
  delete from recettes_envoyees where destinataire is null and created_at < now() - interval '30 days';

  insert into recettes_envoyees (expediteur, destinataire, adresse, de_nom, de_avatar, recipe)
    values (auth.uid(), cible, mail, left(coalesce(nom, 'Un ami'), 60), avatar_, fiche);
  return case when cible is null then 'invitee' else 'envoyee' end;
end $$;

-- La pastille : combien de recettes reçues et pas encore vues.
-- Au passage, les recettes qui attendaient cette adresse sont rattachées au compte :
-- c'est ce qui fait apparaître la pastille à la toute première connexion.
create or replace function public.nb_recettes_recues() returns int
language plpgsql security definer set search_path = public as $$
declare mail text; n int;
begin
  if auth.uid() is null then return 0; end if;
  select lower(u.email) into mail from auth.users u where u.id = auth.uid();
  if mail is not null and mail <> '' then
    update recettes_envoyees set destinataire = auth.uid()
      where destinataire is null and adresse = mail;
  end if;
  select count(*)::int into n from recettes_envoyees
    where destinataire = auth.uid() and lue = false;
  return n;
end $$;

-- J'ai ouvert « Reçues » : la pastille repart à zéro.
create or replace function public.marquer_recettes_lues() returns void
language sql security definer set search_path = public as $$
  update recettes_envoyees set lue = true where destinataire = auth.uid() and lue = false;
$$;

-- Pour la route d'e-mail : MON invitation en attente pour cette adresse (moins de
-- 15 min, mail pas encore parti). La route n'envoie rien sans elle : ce n'est pas
-- un relais de courrier ouvert à tous.
create or replace function public.invitation_a_envoyer(courriel text) returns table (de_nom text, titre text)
language sql stable security definer set search_path = public as $$
  select e.de_nom, left(e.recipe->>'title', 120)
  from recettes_envoyees e
  where e.expediteur = auth.uid()
    and e.destinataire is null
    and e.adresse = lower(trim(coalesce(courriel, '')))
    and e.mail_envoye = false
    and e.created_at > now() - interval '15 minutes'
  order by e.created_at desc
  limit 1;
$$;

create or replace function public.invitation_envoyee(courriel text) returns void
language sql security definer set search_path = public as $$
  update recettes_envoyees set mail_envoye = true
  where expediteur = auth.uid() and destinataire is null
    and adresse = lower(trim(coalesce(courriel, ''))) and mail_envoye = false;
$$;

revoke all on function public.envoyer_recette(text, uuid) from public, anon;
revoke all on function public.nb_recettes_recues() from public, anon;
revoke all on function public.marquer_recettes_lues() from public, anon;
revoke all on function public.invitation_a_envoyer(text) from public, anon;
revoke all on function public.invitation_envoyee(text) from public, anon;
grant execute on function public.envoyer_recette(text, uuid) to authenticated;
grant execute on function public.nb_recettes_recues() to authenticated;
grant execute on function public.marquer_recettes_lues() to authenticated;
grant execute on function public.invitation_a_envoyer(text) to authenticated;
grant execute on function public.invitation_envoyee(text) to authenticated;
