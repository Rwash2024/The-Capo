-- Applied after 0041. The 'fighters' kind is not used by the screen: "أوائل النصابين" (0038) covers it.
-- The ranking page (owner, 2026-11-30): by respect, fighters, robbers and gangs, with filters for country,
-- character, level and a name search. Ranks are numbered inside whatever is being filtered.

create function public.rankings(p_kind text, p_country text default null, p_class text default null, p_level int default null, p_search text default null)
returns table (rank int, name text, class text, female boolean, avatar text, name_effect text, country text, level int, respect int,
  online boolean, value bigint, medals int)
language sql security definer stable set search_path = '' as $$
  with base as (
    select p.id, p.name, p.class, p.female, p.avatar, p.name_effect, p.country, p.created_at, s.level, s.respect,
      s.last_seen > now() - interval '3 minutes' as online,
      case p_kind
        when 'fighters' then (select count(*) from public.fight_log f where f.round_no = s.round_no
            and ((f.attacker_id = p.id and f.broke_defender) or (f.defender_id = p.id and f.broke_attacker)))
        when 'robbers' then s.rob_wins::bigint
        else s.respect::bigint end as value
    from public.player_state s join public.profiles p on p.id = s.player_id
    where auth.uid() is not null and s.round_no = private.round_now()
      and (p_country is null or p.country = p_country)
      and (p_class is null or p.class = p_class)
      and (p_level is null or s.level = p_level)
  ), ranked as (
    select (row_number() over (order by b.value desc, b.respect desc, b.created_at))::int as rank, b.* from base b
  )
  select r.rank, r.name, r.class, r.female, r.avatar, r.name_effect, r.country, r.level, r.respect, r.online, r.value,
    (select count(*)::int from public.medals m where m.player_id = r.id)
  from ranked r
  where p_search is null or btrim(p_search) = '' or position(lower(btrim(p_search)) in lower(r.name)) > 0
  order by r.rank limit 100
$$;

revoke execute on function public.rankings(text, text, text, int, text) from public, anon;
grant execute on function public.rankings(text, text, text, int, text) to authenticated;
