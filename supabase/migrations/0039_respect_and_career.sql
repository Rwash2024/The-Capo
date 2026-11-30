-- Respect and levels work like the old game, with numbers sized for our round (owner, 2026-11-30).
-- Respect is what you are worth now: skills, money, projects, players broken, and deeds with others. Gear counts for nothing.
-- A level needs respect AND solo robberies AND group robberies AND project units. A level once reached is kept.
alter table public.levels add column group_jobs int not null default 0;
alter table public.levels add column projects int not null default 0;
update public.levels l set wins = v.wins, group_jobs = v.jobs, projects = v.units
from (values (1,0,0,0), (2,30,0,0), (3,80,2,1), (4,160,4,2), (5,300,8,3), (6,450,12,5), (7,650,18,7), (8,900,25,9), (9,1200,32,12),
  (10,1500,40,15), (11,1900,50,18), (12,2300,60,22), (13,2800,70,26), (14,3400,85,30), (15,4000,100,35)) as v (level, wins, jobs, units)
where l.level = v.level;

-- respect earned by deeds (gang job, street crew, a mate's bail): it has nothing else to be counted from
alter table public.player_state add column fame bigint not null default 0;

create function private.group_jobs_done(p_player uuid, p_round int) returns int
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.gang_runs g where g.player_id = p_player and g.at >= (select starts_at from public.rounds where no = p_round))::int
    + (select count(*) from public.street_news n where n.player_id = p_player and n.at >= (select starts_at from public.rounds where no = p_round))::int
$$;

create function private.project_units(p_player uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(qty), 0)::int from public.player_projects where player_id = p_player
$$;

create function private.respect_of(s public.player_state) returns int
language sql stable security definer set search_path = '' as $$
  select least(2000000000,
    (s.skill_arm + s.skill_brain + s.skill_charisma)::bigint * 10
    + (s.cash + s.bank + coalesce(s.invest_amount, 0))::bigint / 1000
    + coalesce((select sum(pp.qty * pr.price * (1 + 0.25 * private.upgrade_level(s.player_id, pr.id, s.round_no)))
        from public.player_projects pp join public.projects pr on pr.id = pp.project_id where pp.player_id = s.player_id), 0)::bigint / 200
    + private.breaks(s.player_id, s.round_no)::bigint * 100
    + s.fame)::int
$$;

-- every change to a player passes here, so no other function decides respect or level any more
create function private.career() returns trigger
language plpgsql security definer set search_path = '' as $$
declare nxt public.levels;
begin
  if tg_op = 'INSERT' then
    new.respect := private.respect_of(new);
    return new;
  end if;
  new.level := old.level;
  new.max_coupons := old.max_coupons;
  -- a finished round is frozen: its ranking pays the medals
  if exists (select 1 from public.rounds r where r.no = new.round_no and now() >= r.ends_at) then
    new.respect := old.respect;
    return new;
  end if;
  new.respect := private.respect_of(new);
  loop
    select * into nxt from public.levels where level = new.level + 1;
    exit when not found or new.respect < nxt.respect or new.rob_wins < nxt.wins
      or private.group_jobs_done(new.player_id, new.round_no) < nxt.group_jobs
      or private.project_units(new.player_id) < nxt.projects;
    new.level := new.level + 1;
    new.max_coupons := new.max_coupons + 20;
  end loop;
  return new;
end $$;
create trigger state_career before insert or update on public.player_state for each row execute function private.career();

-- things written after the player's row (a fight, a group robbery) look at the player again
create function private.look_again() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'fight_log' then
    update public.player_state set fame = fame where player_id in (new.attacker_id, new.defender_id);
  else
    update public.player_state set fame = fame where player_id = new.player_id;
  end if;
  return new;
end $$;
create trigger fight_counts after insert on public.fight_log for each row execute function private.look_again();
create trigger street_counts after insert on public.street_news for each row execute function private.look_again();
create trigger gang_run_counts after insert on public.gang_runs for each row execute function private.look_again();

-- starting over also forgets the players broken before it (the fights themselves stay, for the other side)
alter table public.profiles add column reset_at timestamptz;
create or replace function private.breaks(p_player uuid, p_round int) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.fight_log f
  where f.round_no = p_round and f.bot is null
    and f.at > coalesce((select reset_at from public.profiles where id = p_player), '-infinity')
    and ((f.attacker_id = p_player and f.broke_defender) or (f.defender_id = p_player and f.broke_attacker))
$$;

-- the few functions that need to know
do $p$
declare
  fn text; def text; old_text text; new_text text;
  edits text[][] := array[
    -- what the player gets back is the row as the trigger left it
    ['private.sync_state()', 'fullness_at = s.fullness_at where player_id = s.player_id;', 'fullness_at = s.fullness_at where player_id = s.player_id returning * into s;'],
    ['public.rob(integer)', 'exit when not found or s.rob_wins < nxt.wins or s.respect < nxt.respect;', 'exit;'],
    ['public.rob(integer)', 'values (s.player_id, o.id, win, gain);', 'values (s.player_id, o.id, win, gain);
  select p.level - s.level into up from public.player_state p where p.player_id = s.player_id;
  select * into s from public.player_state where player_id = s.player_id;'],
    ['public.street_run(integer,integer)', 'level = r.level, max_coupons = r.max_coupons', 'level = r.level, max_coupons = r.max_coupons, fame = fame + h.respect * p_times'],
    ['public.run_gang_job()', 'level = r.level, max_coupons = r.max_coupons', 'level = r.level, max_coupons = r.max_coupons, fame = fame + 40'],
    ['public.pay_mate_bail(text,boolean)', 'set cash = s.cash, respect = s.respect where', 'set cash = s.cash, fame = fame + gained where'],
    ['public.reset_account()', 'delete from public.player_state where player_id = uid;', 'update public.profiles set reset_at = now() where id = uid;
  delete from public.gang_runs where player_id = uid;
  delete from public.street_news where player_id = uid;
  delete from public.player_state where player_id = uid;']
  ];
begin
  for i in 1 .. array_length(edits, 1) loop
    fn := edits[i][1]; old_text := edits[i][2]; new_text := edits[i][3];
    def := pg_get_functiondef(fn::regprocedure);
    if position(old_text in def) = 0 then raise exception '% is not the expected version (%)', fn, old_text; end if;
    execute replace(def, old_text, new_text);
  end loop;
end $p$;

-- what the next level still needs, besides the numbers already in my state
create function public.career_counts() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('group_jobs', private.group_jobs_done(s.player_id, s.round_no), 'projects', private.project_units(s.player_id))
  from public.player_state s where s.player_id = auth.uid()
$$;

revoke execute on function private.group_jobs_done(uuid, int), private.project_units(uuid), private.respect_of(public.player_state),
  private.career(), private.look_again() from public, anon, authenticated;
revoke execute on function public.career_counts() from public, anon;
grant execute on function public.career_counts() to authenticated;

-- everyone now in the round gets the new number; levels already reached stay
update public.player_state set fame = fame;
