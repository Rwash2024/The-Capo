-- "Today's heroes" (phase B): every game day the newspaper names the players with the most successful robberies,
-- the most money from robberies, and (for laughs) the most failed robberies. When a day is over its heroes get a
-- badge each; badges add up and show next to the name on the players page. Looks only, no power.
-- A finished day is awarded the first time anyone asks for the heroes after it ends (no scheduler needed).

create table public.day_heroes (
  round_no int not null,
  day int not null,
  kind text not null check (kind in ('wins', 'earn', 'fails')),
  player_id uuid not null references public.profiles (id) on delete cascade,
  value bigint not null,
  primary key (round_no, day, kind)
);
alter table public.day_heroes enable row level security;
create policy read_day_heroes on public.day_heroes for select to authenticated using (true);
grant select on public.day_heroes to authenticated;

-- the leader of each kind between two moments (ties: who got there first)
create function private.heroes_between(f timestamptz, u timestamptz)
returns table (kind text, player_id uuid, value bigint)
language sql stable security definer set search_path = '' as $$
  (select 'wins', player_id, count(*) from public.robbery_log where success and created_at >= f and created_at < u
     group by player_id order by 3 desc, max(created_at) limit 1)
  union all
  (select 'earn', player_id, sum(reward)::bigint from public.robbery_log where success and created_at >= f and created_at < u
     group by player_id order by 3 desc, max(created_at) limit 1)
  union all
  (select 'fails', player_id, count(*) from public.robbery_log where not success and created_at >= f and created_at < u
     group by player_id order by 3 desc, max(created_at) limit 1)
$$;

-- yesterday's heroes (awarded once) and today's leaders so far, with names
create function public.heroes()
returns table (period text, kind text, name text, value bigint)
language plpgsql security definer set search_path = '' as $$
declare r public.rounds; d int; t0 timestamptz;
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول.'; end if;
  select * into r from public.rounds where starts_at <= now() order by no desc limit 1;
  if not found then return; end if;
  d := floor(extract(epoch from now() - r.starts_at) / 21600)::int + 1;
  t0 := r.starts_at + (d - 1) * interval '6 hours';
  if d > 1 and not exists (select 1 from public.day_heroes where round_no = r.no and day = d - 1) then
    insert into public.day_heroes (round_no, day, kind, player_id, value)
      select r.no, d - 1, h.kind, h.player_id, h.value from private.heroes_between(t0 - interval '6 hours', t0) h
      on conflict do nothing;
  end if;
  return query
    select 'yesterday', h.kind, p.name, h.value from public.day_heroes h join public.profiles p on p.id = h.player_id
      where h.round_no = r.no and h.day = d - 1
    union all
    select 'today', h.kind, p.name, h.value from private.heroes_between(t0, now() + interval '1 second') h
      join public.profiles p on p.id = h.player_id;
end $$;

-- the leaderboard also carries each player's badge count
drop function public.leaderboard();
create function public.leaderboard()
returns table (name text, class text, female boolean, level int, respect int, country text, online boolean, name_effect text, badges int)
language sql security definer stable set search_path = '' as $$
  select p.name, p.class, p.female, s.level, s.respect, p.country, s.last_seen > now() - interval '3 minutes', p.name_effect,
    (select count(*)::int from public.day_heroes h where h.player_id = p.id and h.round_no = s.round_no)
  from public.player_state s join public.profiles p on p.id = s.player_id
  where auth.uid() is not null
    and s.round_no = (select max(r.no) from public.rounds r where r.starts_at <= now())
  order by s.respect desc, p.created_at
  limit 100
$$;

revoke execute on function private.heroes_between(timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.heroes(), public.leaderboard() from public, anon;
grant execute on function public.heroes(), public.leaderboard() to authenticated;
