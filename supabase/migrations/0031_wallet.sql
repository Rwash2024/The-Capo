-- The wallet (owner, 2026-11-30): "رصيد", the paid balance. No real payment yet: every player gets 50 once, and
-- more only through codes made for the owner. It stays with the account between rounds.
-- Owner's decision: the captain's tip is paid with رصيد (10) instead of game cash.

create table public.wallets (
  player_id uuid primary key references public.profiles (id) on delete cascade,
  balance int not null default 0 check (balance >= 0)
);
create table public.wallet_log (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null,
  amount int not null,
  balance int not null,
  at timestamptz not null default now()
);
create index wallet_log_player on public.wallet_log (player_id, id desc);

-- codes are added by hand (SQL) when the owner asks; each works once
create table public.codes (
  code text primary key check (code = upper(code)),
  amount int not null check (amount between 1 and 5000),
  used_by uuid references public.profiles (id) on delete set null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.code_misses (
  player_id uuid not null references public.profiles (id) on delete cascade,
  at timestamptz not null default now()
);
create index code_misses_player on public.code_misses (player_id, at);

alter table public.wallets enable row level security;
alter table public.wallet_log enable row level security;
alter table public.codes enable row level security;
alter table public.code_misses enable row level security;
revoke all on public.wallets, public.wallet_log, public.codes, public.code_misses from anon, authenticated;

-- the only way a balance changes
create function private.wallet_move(p_player uuid, p_amount int, p_reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare b int;
begin
  insert into public.wallets (player_id) values (p_player) on conflict do nothing;
  select balance into b from public.wallets where player_id = p_player for update;
  if b + p_amount < 0 then raise exception 'رصيدك مش كفاية.'; end if;
  b := b + p_amount;
  update public.wallets set balance = b where player_id = p_player;
  insert into public.wallet_log (player_id, reason, amount, balance) values (p_player, p_reason, p_amount, b);
  return b;
end $$;

-- the welcome gift: everyone who is already playing, and every new player once
create function private.welcome_gift() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.wallet_move(new.id, 50, 'gift');
  return new;
end $$;
create trigger profile_welcome_gift after insert on public.profiles for each row execute function private.welcome_gift();
select private.wallet_move(id, 50, 'gift') from public.profiles;

create function public.my_wallet() returns json
language plpgsql security definer stable set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'سجّل دخولك الأول.'; end if;
  return json_build_object(
    'balance', coalesce((select balance from public.wallets where player_id = uid), 0),
    'log', (select coalesce(json_agg(json_build_object('reason', l.reason, 'amount', l.amount, 'balance', l.balance, 'at', l.at) order by l.id desc), '[]')
      from (select * from public.wallet_log where player_id = uid order by id desc limit 30) l));
end $$;

-- a wrong code answers instead of raising, so the miss stays counted. 5 misses in an hour stop it
create function public.redeem_code(p_code text) returns json
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); got int; b int;
begin
  if uid is null or not exists (select 1 from public.profiles where id = uid) then raise exception 'سجّل دخولك الأول.'; end if;
  perform 1 from public.profiles where id = uid for update;
  if (select count(*) from public.code_misses where player_id = uid and at > now() - interval '1 hour') >= 5 then
    return json_build_object('ok', false, 'message', 'جرّبت أكواد غلط كتير. استنى ساعة.');
  end if;
  update public.codes set used_by = uid, used_at = now()
    where code = upper(btrim(coalesce(p_code, ''))) and used_at is null returning amount into got;
  if got is null then
    insert into public.code_misses (player_id) values (uid);
    return json_build_object('ok', false, 'message', 'الكود غلط أو اتستخدم قبل كده.');
  end if;
  b := private.wallet_move(uid, got, 'code');
  return json_build_object('ok', true, 'amount', got, 'balance', b);
end $$;

-- ---------- the captain now takes رصيد ----------
create or replace function public.harbor() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; today int;
begin
  select * into s from public.player_state where player_id = auth.uid();
  if not found then raise exception 'سجّل دخولك الأول.'; end if;
  select day into today from private.game_day(s.round_no);
  return json_build_object(
    'day', today,
    'now', private.ship_good(s.round_no, today),
    'tip_price', 10,
    'next', (select coalesce(json_agg(json_build_object('day', n.d, 'good_id',
        case when t.day is null then null else private.ship_good(s.round_no, n.d) end) order by n.d), '[]')
      from (select d from private.ships_after(s.round_no, today) d limit 3) n
      left join public.captain_tips t on t.player_id = s.player_id and t.round_no = s.round_no and t.day = n.d));
end $$;

create or replace function public.buy_tip() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; today int; nxt int; b int;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select day into today from private.game_day(s.round_no);
  select d into nxt from private.ships_after(s.round_no, today) d limit 1;
  if nxt is null then raise exception 'مفيش مراكب تانية في الجولة دي.'; end if;
  if exists (select 1 from public.captain_tips where player_id = s.player_id and round_no = s.round_no and day = nxt) then
    raise exception 'انت عارف المركب الجاي عايز إيه.';
  end if;
  insert into public.captain_tips (player_id, round_no, day) values (s.player_id, s.round_no, nxt);
  b := private.wallet_move(s.player_id, -10, 'captain_tip');
  return json_build_object('day', nxt, 'good_id', private.ship_good(s.round_no, nxt), 'balance', b, 'state', row_to_json(s));
end $$;

revoke execute on function private.wallet_move(uuid, int, text), private.welcome_gift() from public, anon, authenticated;
revoke execute on function public.my_wallet(), public.redeem_code(text), public.harbor(), public.buy_tip() from public, anon;
grant execute on function public.my_wallet(), public.redeem_code(text), public.harbor(), public.buy_tip() to authenticated;
