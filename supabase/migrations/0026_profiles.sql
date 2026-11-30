-- The profile page (owner, 2026-11-29): a public card for every player, a player number, and a visitors log.
-- Others see the public part only; cash, skills, age and the visitors list are for the owner of the profile.
alter table public.profiles add column no bigint generated always as identity (start with 1001);
alter table public.profiles add constraint profiles_no_key unique (no);

create table public.profile_visits (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  visitor_id uuid not null references public.profiles (id) on delete cascade,
  at timestamptz not null default now(),
  primary key (owner_id, visitor_id)
);
alter table public.profile_visits enable row level security;
revoke all on public.profile_visits from anon, authenticated;

-- p_name null = my own. Opening someone else's profile records the visit
create function public.player_profile(p_name text default null) returns json
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); p public.profiles; s public.player_state; own boolean; extra json := null; born int;
begin
  if me is null then raise exception 'سجّل دخولك الأول.'; end if;
  if p_name is null then select * into p from public.profiles where id = me;
  else select * into p from public.profiles where name = p_name; end if;
  if not found then raise exception 'اللاعب ده مش موجود.'; end if;
  select * into s from public.player_state where player_id = p.id;
  own := p.id = me;
  if not own then
    insert into public.profile_visits (owner_id, visitor_id) select p.id, me where exists (select 1 from public.profiles where id = me)
      on conflict (owner_id, visitor_id) do update set at = now();
  else
    select birth_year into born from public.player_private where player_id = me;
    extra := json_build_object('cash', s.cash, 'bank', s.bank, 'arm', s.skill_arm, 'brain', s.skill_brain, 'charisma', s.skill_charisma,
      'age', extract(year from now())::int - born,
      'visitors', (select coalesce(json_agg(v), '[]') from (select x.name, x.class, x.female, x.avatar, w.at from public.profile_visits w
        join public.profiles x on x.id = w.visitor_id where w.owner_id = me order by w.at desc limit 20) v));
  end if;
  return json_build_object(
    'name', p.name, 'no', p.no, 'class', p.class, 'female', p.female, 'country', p.country, 'avatar', p.avatar, 'name_effect', p.name_effect,
    'own', own, 'level', s.level, 'level_name', (select name from public.levels where level = s.level), 'respect', s.respect,
    'rank', (select count(*) + 1 from public.player_state o where o.round_no = s.round_no and o.respect > s.respect),
    'players', (select count(*) from public.player_state o where o.round_no = s.round_no),
    'registered', p.created_at, 'last_seen', s.last_seen, 'online', s.last_seen > now() - interval '3 minutes',
    'wins', s.rob_wins, 'fails', (select count(*) from public.robbery_log where player_id = p.id and not success),
    'earned', (select coalesce(sum(reward), 0) from public.robbery_log where player_id = p.id and success),
    'projects', (select coalesce(sum(qty), 0) from public.player_projects where player_id = p.id),
    'heroes', (select count(*) from public.day_heroes where player_id = p.id and round_no = s.round_no),
    'visits', (select count(*) from public.profile_visits where owner_id = p.id),
    'achievements', (select coalesce(json_agg(a.name order by a.id), '[]') from public.player_achievements pa join public.achievements a on a.id = pa.achievement_id where pa.player_id = p.id),
    'medals', (select coalesce(json_agg(m), '[]') from (select title, round_no, kind, rank from public.medals where player_id = p.id order by round_no desc, rank) m),
    'mine', extra);
end $$;

revoke execute on function public.player_profile(text) from public, anon;
grant execute on function public.player_profile(text) to authenticated;
