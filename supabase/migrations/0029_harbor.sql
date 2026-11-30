-- The ships' quay (owner, 2026-11-30): the ship docked today, the next three, and the captain's tip.
-- The ship days are the ones the warehouse already uses (private.ship_good); this only shows them.
-- What a coming ship wants stays hidden until the player pays for the tip, in game money only. Numbers are provisional.

create table public.captain_tips (
  player_id uuid not null references public.profiles (id) on delete cascade,
  round_no int not null references public.rounds (no),
  day int not null,
  primary key (player_id, round_no, day)
);
alter table public.captain_tips enable row level security;
revoke all on public.captain_tips from anon, authenticated;

-- the game days with a ship after p_after, inside the round
create function private.ships_after(r int, p_after int) returns setof int
language sql stable security definer set search_path = '' as $$
  select d from public.rounds x
  cross join lateral generate_series(p_after + 1, floor(extract(epoch from x.ends_at - x.starts_at) / 21600)::int) d
  where x.no = r and private.ship_good(r, d) is not null
  order by d
$$;

create function public.harbor() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; today int;
begin
  select * into s from public.player_state where player_id = auth.uid();
  if not found then raise exception 'سجّل دخولك الأول.'; end if;
  select day into today from private.game_day(s.round_no);
  return json_build_object(
    'day', today,
    'now', private.ship_good(s.round_no, today),
    'tip_price', 5000 * s.level,
    'next', (select coalesce(json_agg(json_build_object('day', n.d, 'good_id',
        case when t.day is null then null else private.ship_good(s.round_no, n.d) end) order by n.d), '[]')
      from (select d from private.ships_after(s.round_no, today) d limit 3) n
      left join public.captain_tips t on t.player_id = s.player_id and t.round_no = s.round_no and t.day = n.d));
end $$;

-- the captain only talks about the very next ship
create function public.buy_tip() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; today int; nxt int; cost bigint;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select day into today from private.game_day(s.round_no);
  select d into nxt from private.ships_after(s.round_no, today) d limit 1;
  if nxt is null then raise exception 'مفيش مراكب تانية في الجولة دي.'; end if;
  if exists (select 1 from public.captain_tips where player_id = s.player_id and round_no = s.round_no and day = nxt) then
    raise exception 'انت عارف المركب الجاي عايز إيه.';
  end if;
  cost := 5000 * s.level;
  if s.cash < cost then raise exception 'فلوسك مش كفاية.'; end if;
  s.cash := s.cash - cost;
  insert into public.captain_tips (player_id, round_no, day) values (s.player_id, s.round_no, nxt);
  update public.player_state set cash = s.cash where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'captain_tip', -cost, s.cash);
  return json_build_object('day', nxt, 'good_id', private.ship_good(s.round_no, nxt), 'state', row_to_json(s));
end $$;

revoke execute on function private.ships_after(int, int) from public, anon, authenticated;
revoke execute on function public.harbor(), public.buy_tip() from public, anon;
grant execute on function public.harbor(), public.buy_tip() to authenticated;
