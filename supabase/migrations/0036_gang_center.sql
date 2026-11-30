-- The gang centre (owner, 2026-11-30): when it was made, gang points and what they buy, the gang's shipment of
-- smuggled goods, each member's record and my points day by day. Numbers are provisional.
--   points: 5 to each of the three on a gang robbery won, 10 to whoever claims a gang task
--   boss or right hand turn points into vault money, 500$ a point
--   shipment: boss asks (3 members at least), it lands 4 game days later; every member who was in by then takes
--   10 units + 1 for every 50 points the gang earned this round (at most 100) of one random good, once per 24 hours

create table public.gang_runs (          -- who went on which gang robbery
  player_id uuid not null references public.profiles (id) on delete cascade,
  gang_id bigint not null references public.gangs (id) on delete cascade,
  at timestamptz not null default now()
);
create index gang_runs_gang on public.gang_runs (gang_id, player_id, at desc);

create table public.gang_points (
  id bigint generated always as identity primary key,
  gang_id bigint not null references public.gangs (id) on delete cascade,
  player_id uuid references public.profiles (id) on delete set null,
  round_no int not null,
  day int not null,
  points int not null,                   -- negative when they are spent
  at timestamptz not null default now()
);
create index gang_points_gang on public.gang_points (gang_id, round_no);

create table public.gang_shipments (
  id bigint generated always as identity primary key,
  gang_id bigint not null references public.gangs (id) on delete cascade,
  round_no int not null,
  good_id int not null references public.goods (id),
  units int not null,
  asked_at timestamptz not null default now(),
  arrives_at timestamptz not null
);
create index gang_shipments_gang on public.gang_shipments (gang_id, id desc);
create table public.gang_shipment_takes (
  shipment_id bigint not null references public.gang_shipments (id) on delete cascade,
  player_id uuid not null references public.profiles (id) on delete cascade,
  at timestamptz not null default now(),
  primary key (shipment_id, player_id)
);
create index gang_takes_player on public.gang_shipment_takes (player_id, at desc);

alter table public.gang_runs enable row level security;
alter table public.gang_points enable row level security;
alter table public.gang_shipments enable row level security;
alter table public.gang_shipment_takes enable row level security;
revoke all on public.gang_runs, public.gang_points, public.gang_shipments, public.gang_shipment_takes from anon, authenticated;

create function private.gang_earn(p_gang bigint, p_player uuid, p_points int) returns void
language sql security definer set search_path = '' as $$
  insert into public.gang_points (gang_id, player_id, round_no, day, points)
  select p_gang, p_player, r, (select day from private.game_day(r)), p_points from private.round_now() r
$$;

-- a seat that was used (the robbery ran) is recorded; leaving a seat is not
create function private.note_run() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.used then insert into public.gang_runs (player_id, gang_id) values (old.player_id, old.gang_id); end if;
  return old;
end $$;
create trigger gang_seat_run after delete on public.gang_seats for each row execute function private.note_run();

create function private.job_points() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.success then
    perform private.gang_earn(new.gang_id, x.player_id, 5) from public.gang_runs x where x.gang_id = new.gang_id and x.at = now();
  end if;
  return new;
end $$;
create trigger gang_job_points after insert on public.gang_jobs for each row execute function private.job_points();

create function private.task_points() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.gang_earn(new.gang_id, auth.uid(), 10);
  return new;
end $$;
create trigger gang_task_points after insert on public.gang_task_claims for each row execute function private.task_points();

create function private.points_left(p_gang bigint) returns int
language sql security definer stable set search_path = '' as $$
  select coalesce(sum(points), 0)::int from public.gang_points where gang_id = p_gang and round_no = private.round_now()
$$;

create function public.gang_center() returns json
language plpgsql security definer set search_path = '' as $$
declare m public.gang_members; r int := private.round_now(); sh public.gang_shipments;
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول.'; end if;
  select * into m from public.gang_members where player_id = auth.uid();
  if not found then return null; end if;
  select * into sh from public.gang_shipments where gang_id = m.gang_id and round_no = r order by id desc limit 1;
  return json_build_object(
    'created', (select created_at from public.gangs where id = m.gang_id),
    'points', private.points_left(m.gang_id),
    'earned', (select coalesce(sum(points), 0) from public.gang_points where gang_id = m.gang_id and round_no = r and points > 0),
    'my_days', (select coalesce(json_agg(json_build_object('day', d.day, 'points', d.p) order by d.day desc), '[]')
      from (select day, sum(points) p from public.gang_points where gang_id = m.gang_id and player_id = auth.uid() and round_no = r and points > 0
            group by day order by day desc limit 14) d),
    'records', (select coalesce(json_agg(json_build_object('name', p.name,
        'jobs', (select count(*) from public.gang_runs u where u.gang_id = m.gang_id and u.player_id = x.player_id and u.at >= x.joined_at),
        'of', (select count(*) from public.gang_jobs j where j.gang_id = m.gang_id and j.at >= x.joined_at),
        'last', (select max(u.at) from public.gang_runs u where u.gang_id = m.gang_id and u.player_id = x.player_id))), '[]')
      from public.gang_members x join public.profiles p on p.id = x.player_id where x.gang_id = m.gang_id),
    'shipment', case when sh.id is null then null else json_build_object('good', (select name from public.goods where id = sh.good_id),
        'units', sh.units, 'arrives_at', sh.arrives_at,
        'taken', exists (select 1 from public.gang_shipment_takes t where t.shipment_id = sh.id and t.player_id = auth.uid()),
        'mine', m.joined_at <= sh.arrives_at) end,
    'next_units', least(100, 10 + (select coalesce(sum(points), 0) from public.gang_points where gang_id = m.gang_id and round_no = r and points > 0) / 50));
end $$;

create function public.invest_points(p_points int) returns json
language plpgsql security definer set search_path = '' as $$
declare m public.gang_members; r int := private.round_now(); money bigint;
begin
  m := private.my_seat();
  if m.role = 'member' then raise exception 'تبديل النقط للريس والدراع اليمين بس.'; end if;
  if exists (select 1 from public.rounds x where x.no = r and now() >= x.ends_at) then raise exception 'الجولة خلصت.'; end if;
  if p_points is null or p_points < 1 or p_points > private.points_left(m.gang_id) then raise exception 'نقط الشلّة مش كفاية.'; end if;
  money := p_points::bigint * 500;
  insert into public.gang_points (gang_id, player_id, round_no, day, points)
    values (m.gang_id, m.player_id, r, (select day from private.game_day(r)), -p_points);
  update public.gangs set vault = vault + money where id = m.gang_id;
  perform private.gang_note(m.gang_id, m.player_id, 'invest', money);
  return json_build_object('amount', money);
end $$;

create function public.ask_shipment() returns void
language plpgsql security definer set search_path = '' as $$
declare m public.gang_members; r int := private.round_now(); n int; good int;
begin
  m := private.my_seat();
  if m.role <> 'boss' then raise exception 'طلب الشحنة للريس بس.'; end if;
  if (select count(*) from public.gang_members where gang_id = m.gang_id) < 3 then raise exception 'الشحنة محتاجة 3 أعضاء على الأقل.'; end if;
  if exists (select 1 from public.gang_shipments where gang_id = m.gang_id and round_no = r and asked_at > now() - interval '24 hours') then
    raise exception 'شحنة واحدة كل يوم.';
  end if;
  if exists (select 1 from public.rounds x where x.no = r and now() + interval '24 hours' >= x.ends_at) then
    raise exception 'الجولة هتخلص قبل ما الشحنة توصل.';
  end if;
  select id into good from public.goods order by random() limit 1;
  select least(100, 10 + coalesce(sum(points), 0) / 50) into n from public.gang_points where gang_id = m.gang_id and round_no = r and points > 0;
  insert into public.gang_shipments (gang_id, round_no, good_id, units, arrives_at) values (m.gang_id, r, good, n, now() + interval '24 hours');
  perform private.gang_note(m.gang_id, m.player_id, 'ship', n);
end $$;

create function public.take_shipment() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; m public.gang_members; sh public.gang_shipments; room int; n int; d int;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  m := private.my_seat();
  select * into sh from public.gang_shipments where gang_id = m.gang_id and round_no = s.round_no order by id desc limit 1;
  if sh.id is null or sh.arrives_at > now() then raise exception 'مفيش شحنة وصلت.'; end if;
  if m.joined_at > sh.arrives_at then raise exception 'دخلت الشلّة بعد ما الشحنة وصلت.'; end if;
  if exists (select 1 from public.gang_shipment_takes where shipment_id = sh.id and player_id = s.player_id) then raise exception 'خدت نصيبك خلاص.'; end if;
  if exists (select 1 from public.gang_shipment_takes where player_id = s.player_id and at > now() - interval '24 hours') then
    raise exception 'خدت شحنة النهارده. استنى لبكرة.';
  end if;
  select private.store_room(s.player_id, s.level, s.round_no) - coalesce(sum(qty), 0)::int into room from public.player_goods where player_id = s.player_id;
  n := least(sh.units, room);
  if n < 1 then raise exception 'مخزنك مليان. بيع حاجة الأول.'; end if;
  select day into d from private.game_day(s.round_no);
  insert into public.player_goods (player_id, good_id, qty, paid, bought_day) values (s.player_id, sh.good_id, n, 0, d)
    on conflict (player_id, good_id) do update set qty = public.player_goods.qty + n, bought_day = d;
  insert into public.gang_shipment_takes (shipment_id, player_id) values (sh.id, s.player_id);
  return json_build_object('units', n, 'good', (select name from public.goods where id = sh.good_id));
end $$;

revoke execute on function private.gang_earn(bigint, uuid, int), private.note_run(), private.job_points(), private.task_points(),
  private.points_left(bigint) from public, anon, authenticated;
revoke execute on function public.gang_center(), public.invest_points(int), public.ask_shipment(), public.take_shipment() from public, anon;
grant execute on function public.gang_center(), public.invest_points(int), public.ask_shipment(), public.take_shipment() to authenticated;
