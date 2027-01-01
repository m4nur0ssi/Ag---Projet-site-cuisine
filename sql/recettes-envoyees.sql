-- « Envoyer une recette à quelqu'un » : à coller UNE FOIS dans Supabase > SQL Editor.
-- Principe : on envoie UNE COPIE de sa recette à une personne qui a un compte
-- (adresse Google). Elle la reçoit dans « Mes recettes > Reçues », avec une bulle
-- de compteur. Personne d'autre ne peut la lire. Elle l'ajoute à ses recettes, ou
-- la refuse.

create table if not exists public.recettes_envoyees (
  id uuid primary key default gen_random_uuid(),
  expediteur uuid not null references auth.users(id) on delete cascade,
  destinataire uuid not null references auth.users(id) on delete cascade,
  de_nom text not null,
  recipe jsonb not null,
  lue boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists recettes_envoyees_dest on public.recettes_envoyees (destinataire, lue);

alter table public.recettes_envoyees enable row level security;
-- Le destinataire lit et supprime ses réceptions. L'expéditeur n'a aucun accès
-- direct : l'envoi passe par la fonction ci-dessous, qui fait les vérifications.
drop policy if exists "reception lecture" on public.recettes_envoyees;
create policy "reception lecture" on public.recettes_envoyees
  for select to authenticated using (destinataire = auth.uid());
drop policy if exists "reception suppression" on public.recettes_envoyees;
create policy "reception suppression" on public.recettes_envoyees
  for delete to authenticated using (destinataire = auth.uid());

-- Envoyer une de MES recettes à l'adresse d'un compte existant.
-- Réponses : 'envoyee' | 'inconnu' | 'toi' | 'deja' | 'introuvable' | 'limite'.
create or replace function public.envoyer_recette(adresse text, recette uuid) returns text
language plpgsql security definer set search_path = public as $$
declare cible uuid; fiche jsonb; nom text;
begin
  if auth.uid() is null then raise exception 'connexion requise'; end if;

  -- 20 envois par jour au plus : pas de liste d'adresses testées en boucle.
  if (select count(*) from recettes_envoyees
      where expediteur = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    return 'limite';
  end if;

  select recipe into fiche from user_recipes
    where id = recette and user_id = auth.uid() and statut = 'prete';
  if fiche is null then return 'introuvable'; end if;

  select id into cible from auth.users where lower(email) = lower(trim(coalesce(adresse, ''))) limit 1;
  if cible is null then return 'inconnu'; end if;
  if cible = auth.uid() then return 'toi'; end if;

  -- Même recette déjà envoyée et pas encore lue : on ne double pas la bulle.
  if exists (select 1 from recettes_envoyees
             where expediteur = auth.uid() and destinataire = cible
               and lue = false and recipe->>'title' = fiche->>'title') then
    return 'deja';
  end if;

  select coalesce(nullif(raw_user_meta_data->>'full_name', ''),
                  nullif(raw_user_meta_data->>'name', ''),
                  split_part(email, '@', 1))
    into nom from auth.users where id = auth.uid();

  insert into recettes_envoyees (expediteur, destinataire, de_nom, recipe)
    values (auth.uid(), cible, left(coalesce(nom, 'Un ami'), 60), fiche);
  return 'envoyee';
end $$;

-- Combien de recettes reçues, pas encore vues (la bulle).
create or replace function public.nb_recettes_recues() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from recettes_envoyees where destinataire = auth.uid() and lue = false;
$$;

-- J'ai ouvert « Reçues » : la bulle repart à zéro.
create or replace function public.marquer_recettes_lues() returns void
language sql security definer set search_path = public as $$
  update recettes_envoyees set lue = true where destinataire = auth.uid() and lue = false;
$$;

revoke all on function public.envoyer_recette(text, uuid) from public, anon;
revoke all on function public.nb_recettes_recues() from public, anon;
revoke all on function public.marquer_recettes_lues() from public, anon;
grant execute on function public.envoyer_recette(text, uuid) to authenticated;
grant execute on function public.nb_recettes_recues() to authenticated;
grant execute on function public.marquer_recettes_lues() to authenticated;
