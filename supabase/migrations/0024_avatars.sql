-- More portraits (owner's own, 2026-11-29). A player picks one, or none to keep the portrait of their character.
-- Looks only. The leaderboard carries the choice so everyone sees it.
alter table public.profiles add column avatar text check (avatar in ('boss', 'hood', 'hat', 'cap'));

create function public.set_avatar(p_avatar text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول.'; end if;
  if p_avatar is not null and p_avatar not in ('boss', 'hood', 'hat', 'cap') then raise exception 'الصورة دي مش موجودة.'; end if;
  update public.profiles set avatar = p_avatar where id = auth.uid();
end $$;

drop function public.leaderboard();
create function public.leaderboard()
returns table (name text, class text, female boolean, level int, respect int, country text, online boolean, name_effect text, badges int, achievements int, medals int, avatar text)
language sql security definer stable set search_path = '' as $$
  select p.name, p.class, p.female, s.level, s.respect, p.country, s.last_seen > now() - interval '3 minutes', p.name_effect,
    (select count(*)::int from public.day_heroes h where h.player_id = p.id and h.round_no = s.round_no),
    (select count(*)::int from public.player_achievements a where a.player_id = p.id),
    (select count(*)::int from public.medals m where m.player_id = p.id),
    p.avatar
  from public.player_state s join public.profiles p on p.id = s.player_id
  where auth.uid() is not null
    and s.round_no = (select max(r.no) from public.rounds r where r.starts_at <= now())
  order by s.respect desc, p.created_at
  limit 100
$$;

revoke execute on function public.set_avatar(text), public.leaderboard() from public, anon;
grant execute on function public.set_avatar(text), public.leaderboard() to authenticated;
