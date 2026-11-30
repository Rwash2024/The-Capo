-- Not every crew is open to everyone (owner, 2026-11-30): a job opens with a level and a day of the round,
-- on top of the power it already asks. Numbers are provisional.
alter table public.street_heists add column min_level int not null default 1;
alter table public.street_heists add column from_day int not null default 1;
update public.street_heists h set min_level = v.lvl, from_day = v.day
from (values (1,1,1), (2,2,1), (3,3,5), (4,5,10), (5,7,20), (6,9,30)) as v (id, lvl, day) where h.id = v.id;

create function private.crew_open(h public.street_heists, p_level int, p_round int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_level < h.min_level then raise exception 'العصابة دي بتتفتح في مستوى %.', h.min_level; end if;
  if coalesce((private.game_day(p_round)).day, 1) < h.from_day then raise exception 'العصابة دي بتتفتح يوم % في الجولة.', h.from_day; end if;
end $$;
revoke execute on function private.crew_open(public.street_heists, int, int) from public, anon, authenticated;

do $p$
declare
  def text;
  edits text[][] := array[
    ['public.crew_join(integer,integer)', 'if private.rob_power(s.player_id) * h.members * 2 < h.power then',
      'perform private.crew_open(h, s.level, s.round_no);
  if private.rob_power(s.player_id) * h.members * 2 < h.power then'],
    ['public.crew_accept(integer,integer)', 's := private.spend_energy(20 * p_times);',
      'perform private.crew_open(h, (select level from public.player_state where player_id = auth.uid()),
    (select round_no from public.player_state where player_id = auth.uid()));
  s := private.spend_energy(20 * p_times);'],
    ['public.bot_board()', '''need'', ceil(h.power / h.members / 2.0))',
      '''need'', ceil(h.power / h.members / 2.0), ''min_level'', h.min_level, ''from_day'', h.from_day,
      ''locked'', case when s.level < h.min_level then ''level'' when coalesce((private.game_day(s.round_no)).day, 1) < h.from_day then ''day'' end)']
  ];
begin
  for i in 1 .. array_length(edits, 1) loop
    def := replace(pg_get_functiondef(edits[i][1]::regprocedure), E'\r\n', E'\n');
    if position(edits[i][2] in def) = 0 then raise exception '% is not the expected version (%)', edits[i][1], edits[i][2]; end if;
    execute replace(def, edits[i][2], replace(edits[i][3], E'\r\n', E'\n'));
  end loop;
end $p$;

-- anyone sitting in a crew that is now closed to them leaves it, with the energy of an accepted job back
do $d$
declare x record;
begin
  for x in select m.player_id, m.round_no from public.bot_members m
      join public.player_state s on s.player_id = m.player_id and s.round_no = m.round_no
      join public.street_heists h on h.id = m.heist_id
      where s.level < h.min_level or coalesce((private.game_day(s.round_no)).day, 1) < h.from_day loop
    perform private.crew_drop(x.player_id, x.round_no);
  end loop;
end $d$;
