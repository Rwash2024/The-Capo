-- A player stays in a virtual crew until leaving it (owner, 2026-11-30): going to refill and coming back should
-- find the same crew. One crew at a time.
create table public.bot_members (
  player_id uuid primary key references public.profiles(id) on delete cascade,
  heist_id int not null references public.street_heists(id), times int not null check (times in (1, 5)),
  round_no int not null);
alter table public.bot_members enable row level security;
revoke all on public.bot_members from anon, authenticated;

-- leaving gives back the energy of an accepted job that was never run
create function private.crew_drop(p_player uuid, p_round int) returns void
language plpgsql security definer set search_path = '' as $$
declare back int;
begin
  with gone as (delete from public.bot_seats where player_id = p_player and round_no = p_round returning times)
  select coalesce(sum(times), 0) * 20 into back from gone;
  if back > 0 then update public.player_state set energy = energy + back where player_id = p_player; end if;
  delete from public.bot_members where player_id = p_player;
end $$;

create function public.crew_join(p_heist int, p_times int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; h public.street_heists;
begin
  s := private.sync_state();
  select * into h from public.street_heists where id = p_heist;
  if not found or p_times is null or p_times not in (1, 5) then raise exception 'السرقة دي مش موجودة.'; end if;
  if private.rob_power(s.player_id) * h.members * 2 < h.power then raise exception 'قوة سرقتك لسه قليلة على السرقة دي.'; end if;
  if not exists (select 1 from public.bot_members where player_id = s.player_id and heist_id = h.id and times = p_times and round_no = s.round_no) then
    perform private.crew_drop(s.player_id, s.round_no);
    insert into public.bot_members (player_id, heist_id, times, round_no) values (s.player_id, h.id, p_times, s.round_no);
  end if;
  select * into s from public.player_state where player_id = s.player_id;
  return s;
end $$;

create function public.crew_quit() returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state;
begin
  s := private.sync_state();
  perform private.crew_drop(s.player_id, s.round_no);
  select * into s from public.player_state where player_id = s.player_id;
  return s;
end $$;

do $p$
declare
  def text;
  edits text[][] := array[
    ['public.bot_board()', '''seats'', (select', '''member'', (select json_build_object(''heist'', c.heist_id, ''times'', c.times) from public.bot_members c
      where c.player_id = s.player_id and c.round_no = s.round_no),
    ''seats'', (select'],
    ['public.crew_accept(integer,integer)', 's := private.spend_energy(20 * p_times);', 'if not exists (select 1 from public.bot_members c where c.player_id = auth.uid() and c.heist_id = h.id and c.times = p_times) then
    raise exception ''انضم للعصابة الأول.'';
  end if;
  s := private.spend_energy(20 * p_times);'],
    ['public.reset_account()', 'delete from public.bot_seats where player_id = uid;', 'delete from public.bot_seats where player_id = uid;
  delete from public.bot_members where player_id = uid;']
  ];
begin
  for i in 1 .. array_length(edits, 1) loop
    def := replace(pg_get_functiondef(edits[i][1]::regprocedure), E'\r\n', E'\n');
    if position(edits[i][2] in def) = 0 then raise exception '% is not the expected version (%)', edits[i][1], edits[i][2]; end if;
    execute replace(def, edits[i][2], replace(edits[i][3], E'\r\n', E'\n'));
  end loop;
end $p$;

-- whoever has an accepted job waiting is a member of that crew
insert into public.bot_members (player_id, heist_id, times, round_no)
  select distinct on (player_id) player_id, heist_id, times, round_no from public.bot_seats order by player_id, round_no desc;

revoke execute on function private.crew_drop(uuid, int) from public, anon, authenticated;
revoke execute on function public.crew_join(int, int), public.crew_quit() from public, anon;
grant execute on function public.crew_join(int, int), public.crew_quit() to authenticated;
