-- Animated name effects: looks only. Free while testing; sold in the store later.
alter table public.profiles add column name_effect text
  check (name_effect in ('gold','neon','lantern','spark','siren','cash'));

create function public.set_name_effect(p_effect text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول.'; end if;
  if p_effect is not null and p_effect not in ('gold','neon','lantern','spark','siren','cash') then
    raise exception 'التأثير ده مش موجود.';
  end if;
  update public.profiles set name_effect = p_effect where id = auth.uid();
end $$;

drop function public.leaderboard();
create function public.leaderboard()
returns table (name text, class text, female boolean, level int, respect int, country text, online boolean, name_effect text)
language sql security definer stable set search_path = '' as $$
  select p.name, p.class, p.female, s.level, s.respect, p.country, s.last_seen > now() - interval '3 minutes', p.name_effect
  from public.player_state s join public.profiles p on p.id = s.player_id
  where auth.uid() is not null
    and s.round_no = (select max(r.no) from public.rounds r where r.starts_at <= now())
  order by s.respect desc, p.created_at
  limit 100
$$;

revoke execute on function public.set_name_effect(text), public.leaderboard() from public, anon;
grant execute on function public.set_name_effect(text), public.leaderboard() to authenticated;
