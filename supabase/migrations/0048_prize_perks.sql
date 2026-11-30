-- Every place wins something of its own (owner, 2026-11-30), and the two boards no longer pay the same.
-- Respect: 3000, 2000, 1000, 500, 500. Players broken: 2000, 1500, 800, 400, 250. A perk lasts until the next
-- round's prizes are given. None of them adds strength: looks, a free wait, or the captain's word.

alter table public.profiles drop constraint profiles_name_effect_check;
alter table public.profiles add constraint profiles_name_effect_check
  check (name_effect in ('gold', 'neon', 'lantern', 'spark', 'siren', 'cash', 'crown', 'bandit'));

create table public.perk_uses (
  player_id uuid not null references public.profiles(id) on delete cascade,
  medal_round int not null, perk text not null, at timestamptz not null default now());
create index on public.perk_uses (player_id, medal_round, perk);
alter table public.perk_uses enable row level security;
revoke all on public.perk_uses from anon, authenticated;

-- did this player finish at this place of this board, the last time prizes were given?
create function private.placed_in(p_player uuid, p_kind text, p_rank int) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.medals where player_id = p_player and kind = p_kind and rank = p_rank
    and round_no = (select max(no) from public.medal_rounds m(no)))
$$;

-- how many free ones are left: finish an upgrade, leave jail, leave hospital, a full heal (one in 24 hours)
create function private.perk_left(p_player uuid, p_perk text) returns int
language sql stable security definer set search_path = '' as $$
  select greatest(0, case
    when p_perk = 'finish' and private.placed_in(p_player, 'overall', 3) then 5
    when p_perk = 'jail' and private.placed_in(p_player, 'scam', 2) then 10
    when p_perk = 'hospital' and private.placed_in(p_player, 'scam', 3) then 10
    when p_perk = 'heal' and private.placed_in(p_player, 'scam', 4) then 1
    else 0 end
    - (select count(*) from public.perk_uses u where u.player_id = p_player and u.perk = p_perk
        and u.medal_round = (select max(no) from public.medal_rounds m(no))
        and (p_perk <> 'heal' or u.at > now() - interval '24 hours')))::int
$$;

create function private.use_perk(p_player uuid, p_perk text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if private.perk_left(p_player, p_perk) < 1 then return false; end if;
  insert into public.perk_uses (player_id, medal_round, perk) select p_player, max(no), p_perk from public.medal_rounds m(no);
  return true;
end $$;

create function public.my_perks() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('tip', private.placed_in(auth.uid(), 'overall', 2),
    'finish', private.perk_left(auth.uid(), 'finish'), 'jail', private.perk_left(auth.uid(), 'jail'),
    'hospital', private.perk_left(auth.uid(), 'hospital'), 'heal', private.perk_left(auth.uid(), 'heal'))
$$;

create or replace function private.round_prizes(r int) returns void
language plpgsql security definer set search_path = '' as $$
declare x record;
begin
  insert into public.medals
    select r, 'overall', q.n, q.id, 'من الخمسة الكبار', q.respect
    from (select p.id, s.respect, row_number() over (order by s.respect desc, p.created_at)::int as n
      from public.player_state s join public.profiles p on p.id = s.player_id where s.round_no = r and s.respect > 0) q
    where q.n in (4, 5);
  insert into public.medals
    select r, 'scam', q.n, q.id,
      (array['كبير النصابين', 'الحريف', 'إيده خفيفة', 'من خمسة النصابين', 'من خمسة النصابين'])[q.n], q.breaks
    from (select p.id, private.breaks(p.id, r) as breaks,
        row_number() over (order by private.breaks(p.id, r) desc, s.respect desc, p.created_at)::int as n
      from public.player_state s join public.profiles p on p.id = s.player_id
      where s.round_no = r and private.breaks(p.id, r) > 0) q
    where q.n <= 5;
  for x in select player_id, kind, rank from public.medals where round_no = r and kind in ('overall', 'scam') and rank <= 5 loop
    perform private.wallet_move(x.player_id,
      case when x.kind = 'overall' then (array[3000, 2000, 1000, 500, 500])[x.rank] else (array[2000, 1500, 800, 400, 250])[x.rank] end, 'prize');
  end loop;
  -- the winners' own effects belong to whoever holds the place now
  update public.profiles set name_effect = null where name_effect in ('crown', 'bandit');
end $$;

do $p$
declare
  def text;
  edits text[][] := array[
    ['public.set_name_effect(text)', '''cash'',''crown'') then', '''cash'',''crown'',''bandit'') then'],
    ['public.set_name_effect(text)', 'not private.placed(auth.uid(), 1) then raise exception ''التأثير ده لبطل الجولة بس.''; end if;',
      'not private.placed_in(auth.uid(), ''overall'', 1) then raise exception ''التأثير ده لبطل الجولة بس.''; end if;
  if p_effect = ''bandit'' and not private.placed_in(auth.uid(), ''scam'', 5) then raise exception ''التأثير ده للخامس في النصابين بس.''; end if;'],
    ['public.rename_player(text)', 'private.placed(p.id, 2)', 'private.placed_in(p.id, ''overall'', 4)'],
    ['public.harbor()', '''tip_price'', 10,', '''tip_price'', case when private.placed_in(s.player_id, ''overall'', 2) then 0 else 10 end,'],
    ['public.buy_tip()', 'b := private.wallet_move(s.player_id, -10, ''captain_tip'');',
      'b := private.wallet_move(s.player_id, case when private.placed_in(s.player_id, ''overall'', 2) then 0 else -10 end, ''captain_tip'');'],
    ['public.finish_upgrade()', 'b := private.wallet_move(', 'if private.use_perk(s.player_id, ''finish'') then price := 0; end if;
  b := private.wallet_move('],
    ['public.clinic(boolean)', 'if s.cash < cost then', 'if p_full and private.use_perk(s.player_id, ''heal'') then cost := 0; end if;
  if s.cash < cost then']
  ];
begin
  for i in 1 .. array_length(edits, 1) loop
    def := replace(pg_get_functiondef(edits[i][1]::regprocedure), E'\r\n', E'\n');
    if position(edits[i][2] in def) = 0 then raise exception '% is not the expected version (%)', edits[i][1], edits[i][2]; end if;
    execute replace(def, edits[i][2], replace(edits[i][3], E'\r\n', E'\n'));
  end loop;
end $p$;

-- leaving early: a winner's free one first, otherwise 5 رصيد, twice a day
create or replace function public.skip_wait() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; b int; from_hospital boolean;
begin
  s := private.sync_state();
  if exists (select 1 from public.rounds r where r.no = s.round_no and now() >= r.ends_at) then raise exception 'الجولة خلصت. استنى الجولة الجاية.'; end if;
  from_hospital := coalesce(s.hospital_until > now(), false);
  if not from_hospital and not coalesce(s.jail_until > now(), false) then raise exception 'انت مش محبوس ولا في المستشفى.'; end if;
  if private.use_perk(s.player_id, case when from_hospital then 'hospital' else 'jail' end) then
    b := coalesce((select balance from public.wallets where player_id = s.player_id), 0);
  else
    if (select count(*) from public.wallet_log where player_id = s.player_id and reason = 'skip' and at > now() - interval '24 hours') >= 2 then
      raise exception 'استخدمت الخروج بالرصيد مرتين النهارده.';
    end if;
    b := private.wallet_move(s.player_id, -5, 'skip');
  end if;
  if from_hospital then
    update public.player_state set hospital_until = null, health = greatest(health, 50), health_at = now(), safe_until = now() + interval '10 minutes' where player_id = s.player_id returning * into s;
  else
    update public.player_state set jail_until = null where player_id = s.player_id returning * into s;
  end if;
  return json_build_object('balance', b, 'state', row_to_json(s));
end $$;

drop function private.placed(uuid, int);
revoke execute on function private.placed_in(uuid, text, int), private.perk_left(uuid, text), private.use_perk(uuid, text),
  private.round_prizes(int) from public, anon, authenticated;
revoke execute on function public.my_perks() from public, anon;
grant execute on function public.my_perks() to authenticated;
