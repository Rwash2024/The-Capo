-- The gang, part 2 (owner, 2026-11-30): the gang robbery, paying a mate's bail, and the gang's daily tasks.
-- Numbers are provisional. Clients get no table access: everything goes through the functions here.
--   robbery: 3 members each put in 20 energy, any of the three runs it. 14,000$ (10% to the vault, the rest in three),
--   40 respect each, and every 50 jobs won add 5,000$ to the vault. Chance = the three robbery powers / 300.

-- who has signed up for the gang's next job. Leaving the gang removes the seat and gives the energy back
create table public.gang_seats (
  player_id uuid primary key references public.gang_members (player_id) on delete cascade,
  gang_id bigint not null references public.gangs (id) on delete cascade,
  round_no int not null,
  used boolean not null default false,
  at timestamptz not null default now()
);
create index gang_seats_gang on public.gang_seats (gang_id);

create table public.gang_jobs (
  id bigint generated always as identity primary key,
  gang_id bigint not null references public.gangs (id) on delete cascade,
  round_no int not null,
  success boolean not null,
  at timestamptz not null default now()
);
create index gang_jobs_gang on public.gang_jobs (gang_id, round_no, at);

create table public.gang_task_claims (
  gang_id bigint not null references public.gangs (id) on delete cascade,
  round_no int not null,
  day int not null,
  task int not null,
  primary key (gang_id, round_no, day, task)
);

alter table public.gang_seats enable row level security;
alter table public.gang_jobs enable row level security;
alter table public.gang_task_claims enable row level security;
revoke all on public.gang_seats, public.gang_jobs, public.gang_task_claims from anon, authenticated;

create function private.refund_seat() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not old.used then
    update public.player_state set energy = energy + 20 where player_id = old.player_id and round_no = old.round_no;
  end if;
  return old;
end $$;
create trigger gang_seat_refund before delete on public.gang_seats for each row execute function private.refund_seat();

-- ---------- the gang robbery ----------
create function public.join_gang_job() returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; m public.gang_members;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  m := private.my_seat();
  delete from public.gang_seats where gang_id = m.gang_id and round_no < s.round_no;
  if exists (select 1 from public.gang_seats where player_id = s.player_id) then raise exception 'انت داخل في السرقة بالفعل.'; end if;
  if (select count(*) from public.gang_seats where gang_id = m.gang_id) >= 3 then raise exception 'العدد كمل خلاص.'; end if;
  if s.energy < 20 then raise exception 'محتاج 20 طاقة.'; end if;
  if s.energy >= s.max_energy then s.energy_at := now(); end if;
  s.energy := s.energy - 20;
  update public.player_state set energy = s.energy, energy_at = s.energy_at where player_id = s.player_id;
  insert into public.gang_seats (player_id, gang_id, round_no) values (s.player_id, m.gang_id, s.round_no);
  return s;
end $$;

create function public.leave_gang_job() returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; m public.gang_members;
begin
  s := private.sync_state();
  m := private.my_seat();
  delete from public.gang_seats where player_id = s.player_id;
  select * into s from public.player_state where player_id = s.player_id;
  return s;
end $$;

create function private.team_power(p_gang bigint) returns int
language sql security definer stable set search_path = '' as $$
  select coalesce(sum(s.skill_arm + s.skill_brain
      + round(coalesce((select power from public.gear where id = s.weapon_id), 0) * (private.perk(s.player_id)).gear_mult)), 0)::int
  from public.gang_seats j join public.player_state s on s.player_id = j.player_id where j.gang_id = p_gang
$$;

create function public.run_gang_job() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; m public.gang_members; r public.player_state; chance int; win boolean;
  share int := 4200; vault_cut int := 1400; goal int := 0; mins int := 0; protected boolean; ev public.events_catalog;
  nxt public.levels; team uuid[];
begin
  s := private.sync_state();
  perform private.assert_free(s);
  m := private.my_seat();
  delete from public.gang_seats where gang_id = m.gang_id and round_no < s.round_no;
  select array_agg(player_id) into team from public.gang_seats where gang_id = m.gang_id;
  if not coalesce(s.player_id = any (team), false) then raise exception 'ادخل في السرقة الأول.'; end if;
  if array_length(team, 1) < 3 then raise exception 'لسه العدد مكملش.'; end if;

  select * into ev from public.events_catalog where kind = coalesce((private.today(s.round_no)).event, 'normal');
  chance := greatest(5, least(100, round(private.team_power(m.gang_id) / 300.0 * 100)));
  win := random() * 100 < chance;
  update public.gang_seats set used = true where gang_id = m.gang_id;
  delete from public.gang_seats where gang_id = m.gang_id;
  insert into public.gang_jobs (gang_id, round_no, success) values (m.gang_id, s.round_no, win);

  if win then
    for r in select * from public.player_state where player_id = any (team) order by player_id for update loop
      r.cash := r.cash + share;
      r.respect := r.respect + 40;
      loop
        select * into nxt from public.levels where level = r.level + 1;
        exit when not found or r.rob_wins < nxt.wins or r.respect < nxt.respect;
        r.level := r.level + 1;
        r.max_coupons := r.max_coupons + 20;
      end loop;
      update public.player_state set cash = r.cash, respect = r.respect, level = r.level, max_coupons = r.max_coupons
        where player_id = r.player_id;
      insert into public.money_log (player_id, reason, amount, balance) values (r.player_id, 'gang_job', share, r.cash);
    end loop;
    if (select count(*) from public.gang_jobs where gang_id = m.gang_id and round_no = s.round_no and success) % 50 = 0 then
      goal := 5000;
    end if;
    update public.gangs set vault = vault + vault_cut + goal where id = m.gang_id;
    perform private.gang_note(m.gang_id, s.player_id, 'job', vault_cut);
    if goal > 0 then perform private.gang_note(m.gang_id, null, 'goal', goal); end if;
  else
    -- only the one who ran it is caught; new players are not jailed in their first 3 days
    select p.created_at > now() - interval '3 days' into protected from public.profiles p where p.id = s.player_id;
    if not protected then
      mins := greatest(1, round(greatest(2, least(45, 5 + greatest(1, round(20 * (100 - chance) / 50.0)) * 2)) * ev.jail_mult));
      update public.player_state set jail_until = now() + mins * interval '1 minute' where player_id = s.player_id;
    end if;
    perform private.gang_note(m.gang_id, s.player_id, 'job_fail', 0);
  end if;

  select * into s from public.player_state where player_id = s.player_id;
  return json_build_object('success', win, 'chance', chance, 'share', case when win then share else 0 end,
    'vault', case when win then vault_cut + goal else 0 end, 'goal', goal, 'jail_minutes', mins, 'state', row_to_json(s));
end $$;

-- ---------- a mate's bail ----------
create function private.bail_cost(p_player uuid) returns bigint
language sql security definer stable set search_path = '' as $$
  select ceil(greatest(100, ceil(extract(epoch from s.jail_until - now()) / 60) * 150) * (private.perk(s.player_id)).bail_mult)::bigint
  from public.player_state s where s.player_id = p_player and s.jail_until > now()
$$;

-- from my own cash (10 respect, at most 5 times a game day) or from the vault (boss and right hand)
create function public.pay_mate_bail(p_name text, p_from_vault boolean) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; m public.gang_members; who uuid; cost bigint; gained int := 0; d record;
begin
  s := private.sync_state();
  if exists (select 1 from public.rounds x where x.no = s.round_no and now() >= x.ends_at) then
    raise exception 'الجولة خلصت. استنى الجولة الجاية.';
  end if;
  m := private.my_seat();
  who := private.player_by_name(p_name);
  if who = s.player_id then raise exception 'دي كفالتك انت. ادفعها من صفحة الحجز.'; end if;
  if not exists (select 1 from public.gang_members where gang_id = m.gang_id and player_id = who) then
    raise exception 'اللاعب ده مش في شلّتك.';
  end if;
  perform 1 from public.player_state where player_id = who for update;
  cost := private.bail_cost(who);
  if cost is null then raise exception 'اللاعب ده مش في الحجز.'; end if;

  if coalesce(p_from_vault, false) then
    if m.role = 'member' then raise exception 'الدفع من الخزنة للريس والدراع اليمين بس.'; end if;
    update public.gangs set vault = vault - cost where id = m.gang_id and vault >= cost;
    if not found then raise exception 'الخزنة مفيهاش المبلغ ده.'; end if;
    perform private.gang_note(m.gang_id, who, 'bail_vault', cost);
  else
    if s.cash < cost then raise exception 'فلوسك مش كفاية للكفالة.'; end if;
    s.cash := s.cash - cost;
    select * into d from private.game_day(s.round_no);
    if (select count(*) from public.money_log where player_id = s.player_id and reason = 'mate_bail' and created_at >= d.starts) < 5 then
      gained := 10;
      s.respect := s.respect + gained;
    end if;
    update public.player_state set cash = s.cash, respect = s.respect where player_id = s.player_id;
    insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'mate_bail', -cost, s.cash);
    perform private.gang_note(m.gang_id, who, 'bail_mate', cost);
  end if;
  update public.player_state set jail_until = null where player_id = who;
  return json_build_object('cost', cost, 'respect', gained, 'state', row_to_json(s));
end $$;

-- ---------- three tasks every game day, done together, paid into the vault ----------
create function private.gang_task_have(p_gang bigint, p_task int, p_from timestamptz) returns int
language sql security definer stable set search_path = '' as $$
  select case p_task
    when 1 then (select count(*) from public.gang_jobs where gang_id = p_gang and success and at >= p_from)
    when 2 then (select count(*) from public.robbery_log l join public.gang_members x on x.player_id = l.player_id
        where x.gang_id = p_gang and l.success and l.created_at >= greatest(p_from, x.joined_at))
    when 3 then (select count(*) from public.money_log l join public.gang_members x on x.player_id = l.player_id
        where x.gang_id = p_gang and (l.reason like 'order:%' or l.reason like 'fill_up:%') and l.created_at >= greatest(p_from, x.joined_at))
  end::int
$$;
create function private.gang_task_need(p_task int) returns int
language sql immutable set search_path = '' as $$ select case p_task when 1 then 3 when 2 then 100 when 3 then 20 end $$;
create function private.gang_task_pay(p_task int) returns int
language sql immutable set search_path = '' as $$ select case p_task when 1 then 5000 when 2 then 3000 when 3 then 2000 end $$;

create function public.claim_gang_task(p_task int) returns json
language plpgsql security definer set search_path = '' as $$
declare m public.gang_members; r int := private.round_now(); d record; pay int;
begin
  m := private.my_seat();
  select * into d from private.game_day(r);
  if exists (select 1 from public.rounds x where x.no = r and now() >= x.ends_at) then raise exception 'الجولة خلصت.'; end if;
  pay := private.gang_task_pay(p_task);
  if pay is null then raise exception 'المهمة دي مش موجودة.'; end if;
  if (select count(*) from public.gang_members where gang_id = m.gang_id) < 3 then raise exception 'مهام الشلّة محتاجة 3 أعضاء على الأقل.'; end if;
  if private.gang_task_have(m.gang_id, p_task, d.starts) < private.gang_task_need(p_task) then raise exception 'المهمة لسه مخلصتش.'; end if;
  insert into public.gang_task_claims (gang_id, round_no, day, task) values (m.gang_id, r, d.day, p_task) on conflict do nothing;
  if not found then raise exception 'الجايزة دي اتاخدت خلاص.'; end if;
  update public.gangs set vault = vault + pay where id = m.gang_id;
  perform private.gang_note(m.gang_id, m.player_id, 'task', pay);
  return json_build_object('amount', pay);
end $$;

-- everything the gang screen needs about the work
create function public.gang_work() returns json
language plpgsql security definer set search_path = '' as $$
declare m public.gang_members; r int := private.round_now(); d record; power int;
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول.'; end if;
  select * into m from public.gang_members where player_id = auth.uid();
  if not found then return null; end if;
  perform private.lock_gang(m.gang_id);
  delete from public.gang_seats where gang_id = m.gang_id and round_no < r;
  select * into d from private.game_day(r);
  power := private.team_power(m.gang_id);
  return json_build_object(
    'seats', (select coalesce(json_agg(p.name order by j.at), '[]') from public.gang_seats j
      join public.profiles p on p.id = j.player_id where j.gang_id = m.gang_id),
    'joined', exists (select 1 from public.gang_seats where player_id = m.player_id),
    'chance', greatest(5, least(100, round(power / 300.0 * 100))),
    'wins', (select count(*) from public.gang_jobs where gang_id = m.gang_id and round_no = r and success),
    'ends', d.ends,
    'tasks', (select json_agg(json_build_object('id', t, 'need', private.gang_task_need(t), 'pay', private.gang_task_pay(t),
        'have', least(private.gang_task_have(m.gang_id, t, d.starts), private.gang_task_need(t)),
        'claimed', exists (select 1 from public.gang_task_claims c where c.gang_id = m.gang_id and c.round_no = r and c.day = d.day and c.task = t))
        order by t)
      from generate_series(1, 3) t),
    'jailed', (select coalesce(json_agg(json_build_object('name', p.name, 'until', s.jail_until, 'cost', private.bail_cost(p.id))), '[]')
      from public.gang_members x join public.profiles p on p.id = x.player_id join public.player_state s on s.player_id = x.player_id
      where x.gang_id = m.gang_id and x.player_id <> m.player_id and s.jail_until > now()));
end $$;

revoke execute on function private.refund_seat(), private.team_power(bigint), private.bail_cost(uuid),
  private.gang_task_have(bigint, int, timestamptz), private.gang_task_need(int), private.gang_task_pay(int) from public, anon, authenticated;
revoke execute on function public.join_gang_job(), public.leave_gang_job(), public.run_gang_job(), public.pay_mate_bail(text, boolean),
  public.claim_gang_task(int), public.gang_work() from public, anon;
grant execute on function public.join_gang_job(), public.leave_gang_job(), public.run_gang_job(), public.pay_mate_bail(text, boolean),
  public.claim_gang_task(int), public.gang_work() to authenticated;
