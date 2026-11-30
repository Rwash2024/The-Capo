-- Free رصيد (owner, 2026-11-30): the four big challenges pay it along with the cash, once a round each.

alter table public.hara_missions add column reward_credits int not null default 0;
update public.hara_missions set reward_credits = case id when 201 then 20 when 202 then 20 when 203 then 30 when 204 then 30 end
  where id in (201, 202, 203, 204);

create or replace function public.claim_hara(p_id int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; m public.hara_missions; credits int := 0; tag text;
begin
  s := private.sync_state();
  select * into m from public.hara_missions where id = p_id;
  if not found then raise exception 'المهمة دي مش موجودة.'; end if;
  if m.level > s.level then raise exception 'المهمة دي بتتفتح في مستوى %.', m.level; end if;
  if exists (select 1 from public.hara_claims where player_id = s.player_id and mission_id = m.id) then raise exception 'استلمت الجايزة دي قبل كده.'; end if;
  if private.hara_have(s, m) < m.need then raise exception 'لسه مخلصتش المطلوب.'; end if;
  insert into public.hara_claims (player_id, mission_id) values (s.player_id, m.id);
  s.cash := s.cash + m.reward_cash;
  s.coupons := s.coupons + m.reward_coupons;
  update public.player_state set cash = s.cash, coupons = s.coupons where player_id = s.player_id;
  if m.reward_cash > 0 then
    insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'hara:' || m.id, m.reward_cash, s.cash);
  end if;
  -- the wallet's own record keeps it to once a round, even if the claims are cleared by starting over
  tag := 'challenge:' || m.id || ':' || s.round_no;
  if m.reward_credits > 0 and not exists (select 1 from public.wallet_log where player_id = s.player_id and reason = tag) then
    credits := m.reward_credits;
    perform private.wallet_move(s.player_id, credits, tag);
  end if;
  return json_build_object('cash', m.reward_cash, 'coupons', m.reward_coupons, 'credits', credits, 'state', row_to_json(s));
end $$;
