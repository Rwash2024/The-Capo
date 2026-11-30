-- Street crews (owner, 2026-11-30): group robberies for anyone, with or without a gang. Numbers are provisional.
--   Each robbery has two boards: once, or five times in a row. A player accepts (20 energy per run), and when the
--   board is full any one of them runs it. One roll for the whole batch: success pays every run to everyone;
--   failure pays nothing and jails only the one who ran it. Everyone gets a note of the result.

create table public.street_heists (
  id int primary key,
  name text not null,
  members int not null,
  power int not null,       -- the team's total for a sure job
  pay int not null,         -- each member, per run
  respect int not null default 50
);
insert into public.street_heists (id, name, members, power, pay) values
  (1, 'كشك الصرافة',        2,   60,  2000),
  (2, 'عربية التوزيع',       2,  150,  5000),
  (3, 'مخزن الأجهزة',        3,  360,  8000),
  (4, 'محل الدهب في السوق',   4,  800, 14000),
  (5, 'حاوية على الرصيف',     5, 1750, 25000),
  (6, 'خزنة البرج',          6, 3600, 42000);

create table public.street_seats (
  player_id uuid not null references public.profiles (id) on delete cascade,
  heist_id int not null references public.street_heists (id),
  times int not null check (times in (1, 5)),
  round_no int not null,
  used boolean not null default false,
  at timestamptz not null default now(),
  primary key (player_id, heist_id, times)
);
create index street_seats_board on public.street_seats (heist_id, times);

create table public.street_news (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.profiles (id) on delete cascade,
  heist_id int not null references public.street_heists (id),
  times int not null,
  success boolean not null,
  share bigint not null default 0,
  at timestamptz not null default now(),
  seen boolean not null default false
);
create index street_news_player on public.street_news (player_id, id desc);

alter table public.street_heists enable row level security;
alter table public.street_seats enable row level security;
alter table public.street_news enable row level security;
revoke all on public.street_heists, public.street_seats, public.street_news from anon, authenticated;

create function private.rob_power(uid uuid) returns int
language sql security definer stable set search_path = '' as $$
  select (s.skill_arm + s.skill_brain
    + round(coalesce((select power from public.gear where id = s.weapon_id), 0) * (private.perk(s.player_id)).gear_mult))::int
  from public.player_state s where s.player_id = uid
$$;

-- leaving a board gives the energy back, however the seat goes
create function private.refund_street() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not old.used then
    update public.player_state set energy = energy + 20 * old.times where player_id = old.player_id and round_no = old.round_no;
  end if;
  return old;
end $$;
create trigger street_seat_refund before delete on public.street_seats for each row execute function private.refund_street();

create function public.street_board() returns json
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r int := private.round_now(); mine int;
begin
  if uid is null then raise exception 'سجّل دخولك الأول.'; end if;
  mine := coalesce(private.rob_power(uid), 0);
  return json_build_object(
    'power', mine,
    'heists', (select json_agg(json_build_object('id', h.id, 'name', h.name, 'members', h.members, 'power', h.power, 'pay', h.pay,
        'respect', h.respect, 'strong', mine * h.members * 2 >= h.power,
        'boards', (select json_agg(json_build_object('times', t,
            'joined', exists (select 1 from public.street_seats x where x.heist_id = h.id and x.times = t and x.round_no = r and x.player_id = uid),
            'chance', greatest(5, least(100, round(coalesce((select sum(private.rob_power(x.player_id)) from public.street_seats x
                where x.heist_id = h.id and x.times = t and x.round_no = r), 0)::numeric / h.power * 100))),
            'seats', (select coalesce(json_agg(json_build_object('name', p.name, 'class', p.class, 'female', p.female, 'avatar', p.avatar,
                  'country', p.country, 'level', s.level, 'respect', s.respect, 'online', s.last_seen > now() - interval '3 minutes') order by x.at), '[]')
                from public.street_seats x join public.profiles p on p.id = x.player_id join public.player_state s on s.player_id = x.player_id
                where x.heist_id = h.id and x.times = t and x.round_no = r)) order by t)
          from unnest(array[1, 5]) t)) order by h.id)
      from public.street_heists h),
    'news', (select coalesce(json_agg(json_build_object('name', h.name, 'times', n.times, 'success', n.success, 'share', n.share) order by n.id desc), '[]')
      from public.street_news n join public.street_heists h on h.id = n.heist_id where n.player_id = uid and not n.seen));
end $$;

create function public.street_seen() returns void
language sql security definer set search_path = '' as $$
  update public.street_news set seen = true where player_id = auth.uid() and not seen
$$;

create function public.street_join(p_heist int, p_times int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; h public.street_heists; need int;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into h from public.street_heists where id = p_heist;
  if not found or p_times not in (1, 5) or p_times is null then raise exception 'السرقة دي مش موجودة.'; end if;
  perform pg_advisory_xact_lock(7000 + h.id * 10 + p_times);
  delete from public.street_seats where round_no < s.round_no and (player_id = s.player_id or (heist_id = h.id and times = p_times));
  if exists (select 1 from public.street_seats where player_id = s.player_id and heist_id = h.id and times = p_times) then
    raise exception 'انت داخل في السرقة دي بالفعل.';
  end if;
  if (select count(*) from public.street_seats where player_id = s.player_id) >= 3 then
    raise exception 'انت داخل في 3 سرقات. استنى واحدة تخلص أو انسحب.';
  end if;
  if private.rob_power(s.player_id) * h.members * 2 < h.power then raise exception 'قوة سرقتك لسه قليلة على السرقة دي.'; end if;
  if (select count(*) from public.street_seats where heist_id = h.id and times = p_times) >= h.members then
    raise exception 'العدد كمل خلاص.';
  end if;
  need := 20 * p_times;
  if s.energy < need then raise exception 'محتاج % طاقة.', need; end if;
  if s.energy >= s.max_energy then s.energy_at := now(); end if;
  s.energy := s.energy - need;
  update public.player_state set energy = s.energy, energy_at = s.energy_at where player_id = s.player_id;
  insert into public.street_seats (player_id, heist_id, times, round_no) values (s.player_id, h.id, p_times, s.round_no);
  return s;
end $$;

create function public.street_leave(p_heist int, p_times int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state;
begin
  s := private.sync_state();
  perform pg_advisory_xact_lock(7000 + p_heist * 10 + p_times);
  delete from public.street_seats where player_id = s.player_id and heist_id = p_heist and times = p_times;
  select * into s from public.player_state where player_id = s.player_id;
  return s;
end $$;

create function public.street_run(p_heist int, p_times int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; h public.street_heists; r public.player_state; team uuid[]; chance int; win boolean;
  share bigint := 0; mins int := 0; protected boolean; ev public.events_catalog; nxt public.levels;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into h from public.street_heists where id = p_heist;
  if not found or p_times not in (1, 5) or p_times is null then raise exception 'السرقة دي مش موجودة.'; end if;
  perform pg_advisory_xact_lock(7000 + h.id * 10 + p_times);
  delete from public.street_seats where round_no < s.round_no and heist_id = h.id and times = p_times;
  select array_agg(player_id) into team from public.street_seats where heist_id = h.id and times = p_times;
  if not coalesce(s.player_id = any (team), false) then raise exception 'ادخل في السرقة الأول.'; end if;
  if array_length(team, 1) < h.members then raise exception 'لسه العدد مكملش.'; end if;

  select * into ev from public.events_catalog where kind = coalesce((private.today(s.round_no)).event, 'normal');
  chance := greatest(5, least(100, round((select sum(private.rob_power(u)) from unnest(team) u)::numeric / h.power * 100)));
  win := random() * 100 < chance;
  update public.street_seats set used = true where heist_id = h.id and times = p_times;
  delete from public.street_seats where heist_id = h.id and times = p_times;

  if win then
    share := h.pay::bigint * p_times;
    for r in select * from public.player_state where player_id = any (team) order by player_id for update loop
      r.cash := r.cash + share;
      r.respect := r.respect + h.respect * p_times;
      loop
        select * into nxt from public.levels where level = r.level + 1;
        exit when not found or r.rob_wins < nxt.wins or r.respect < nxt.respect;
        r.level := r.level + 1;
        r.max_coupons := r.max_coupons + 20;
      end loop;
      update public.player_state set cash = r.cash, respect = r.respect, level = r.level, max_coupons = r.max_coupons
        where player_id = r.player_id;
      insert into public.money_log (player_id, reason, amount, balance) values (r.player_id, 'street_job', share, r.cash);
    end loop;
  else
    select p.created_at > now() - interval '3 days' into protected from public.profiles p where p.id = s.player_id;
    if not protected then
      mins := greatest(1, round(least(45, 5 + greatest(1, round(20 * p_times * (100 - chance) / 50.0)) * 2) * ev.jail_mult));
      update public.player_state set jail_until = now() + mins * interval '1 minute' where player_id = s.player_id;
    end if;
  end if;
  insert into public.street_news (player_id, heist_id, times, success, share, seen)
    select u, h.id, p_times, win, share, u = s.player_id from unnest(team) u;

  select * into s from public.player_state where player_id = s.player_id;
  return json_build_object('success', win, 'chance', chance, 'share', share, 'respect', case when win then h.respect * p_times else 0 end,
    'times', p_times, 'jail_minutes', mins, 'state', row_to_json(s));
end $$;

revoke execute on function private.rob_power(uuid), private.refund_street() from public, anon, authenticated;
revoke execute on function public.street_board(), public.street_seen(), public.street_join(int, int), public.street_leave(int, int),
  public.street_run(int, int) from public, anon;
grant execute on function public.street_board(), public.street_seen(), public.street_join(int, int), public.street_leave(int, int),
  public.street_run(int, int) to authenticated;
