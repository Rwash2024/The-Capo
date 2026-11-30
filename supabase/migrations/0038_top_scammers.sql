-- "أوائل النصابين" (owner, 2026-11-30): players ranked by how many real players they broke this round.
-- Computer opponents don't count; the fight rules already cap how often the same person can be broken.
create function private.breaks(p_player uuid, p_round int) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.fight_log f
  where f.round_no = p_round and f.bot is null
    and ((f.attacker_id = p_player and f.broke_defender) or (f.defender_id = p_player and f.broke_attacker))
$$;

create function public.top_scammers() returns table (name text, class text, female boolean, avatar text, name_effect text, country text,
  level int, respect int, online boolean, breaks int)
language sql stable security definer set search_path = '' as $$
  select p.name, p.class, p.female, p.avatar, p.name_effect, p.country, s.level, s.respect,
    s.last_seen > now() - interval '3 minutes', b.n
  from public.player_state s join public.profiles p on p.id = s.player_id
  cross join lateral (select private.breaks(s.player_id, s.round_no) as n) b
  where auth.uid() is not null and b.n > 0
    and s.round_no = (select max(r.no) from public.rounds r where r.starts_at <= now())
  order by b.n desc, s.respect desc, p.created_at
  limit 100
$$;

-- the profile card shows the count too
do $p$
declare def text := pg_get_functiondef('public.player_profile(text)'::regprocedure);
begin
  if position('''bio'', p.bio,' in def) = 0 or position('''breaks''' in def) > 0 then
    raise exception 'player_profile is not the expected version';
  end if;
  def := replace(def, '''bio'', p.bio,', '''bio'', p.bio, ''breaks'', private.breaks(p.id, (select max(r.no) from public.rounds r where r.starts_at <= now())),');
  execute def;
end $p$;

revoke execute on function private.breaks(uuid, int) from public, anon, authenticated;
revoke execute on function public.top_scammers() from public, anon;
grant execute on function public.top_scammers() to authenticated;
