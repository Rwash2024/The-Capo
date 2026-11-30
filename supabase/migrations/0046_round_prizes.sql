-- Prizes at the end of a round (owner, 2026-11-30), for the top five by respect and the top five by players broken:
-- 3000, 2000, 1000, 500 and 500 رصيد. The rest is looks: the app frames and titles the first three from the medals,
-- the champion gets a name effect of their own, and the second one more change of name.

alter table public.profiles drop constraint profiles_name_effect_check;
alter table public.profiles add constraint profiles_name_effect_check
  check (name_effect in ('gold', 'neon', 'lantern', 'spark', 'siren', 'cash', 'crown'));
alter table public.profiles add column renamed_bonus int;

-- did this player finish here, on either board, in the round whose prizes were given last?
create function private.placed(p_player uuid, p_rank int) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.medals where player_id = p_player and rank = p_rank and kind in ('overall', 'scam')
    and round_no = (select max(no) from public.medal_rounds m(no)))
$$;

create function private.round_prizes(r int) returns void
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
      (array['أكبر نصاب', 'تاني النصابين', 'تالت النصابين', 'من خمسة النصابين', 'من خمسة النصابين'])[q.n], q.breaks
    from (select p.id, private.breaks(p.id, r) as breaks,
        row_number() over (order by private.breaks(p.id, r) desc, s.respect desc, p.created_at)::int as n
      from public.player_state s join public.profiles p on p.id = s.player_id
      where s.round_no = r and private.breaks(p.id, r) > 0) q
    where q.n <= 5;
  for x in select player_id, rank from public.medals where round_no = r and kind in ('overall', 'scam') and rank <= 5 loop
    perform private.wallet_move(x.player_id, (array[3000, 2000, 1000, 500, 500])[x.rank], 'prize');
  end loop;
  -- the champion's effect belongs to whoever holds the title now
  update public.profiles set name_effect = null where name_effect = 'crown';
end $$;

do $p$
declare
  def text;
  edits text[][] := array[
    -- the old medals first, then the new places and the money, once for each round
    ['private.award_medals(integer)', E'order by sum(l.reward) desc limit 1;\n', E'order by sum(l.reward) desc limit 1;\n  perform private.round_prizes(r);\n'],
    ['public.set_name_effect(text)', '(''gold'',''neon'',''lantern'',''spark'',''siren'',''cash'') then', '(''gold'',''neon'',''lantern'',''spark'',''siren'',''cash'',''crown'') then'],
    ['public.set_name_effect(text)', 'update public.profiles set name_effect = p_effect', 'if p_effect = ''crown'' and not private.placed(auth.uid(), 1) then raise exception ''التأثير ده لبطل الجولة بس.''; end if;
  update public.profiles set name_effect = p_effect'],
    ['public.rename_player(text)', 'if p.renamed_round = r then raise', 'if p.renamed_round = r and not (private.placed(p.id, 2) and p.renamed_bonus is distinct from r) then raise'],
    ['public.rename_player(text)', 'set name = nm, renamed_round = r', 'set name = nm, renamed_bonus = case when renamed_round = r then r else renamed_bonus end, renamed_round = r']
  ];
begin
  for i in 1 .. array_length(edits, 1) loop
    def := replace(pg_get_functiondef(edits[i][1]::regprocedure), E'\r\n', E'\n');
    if position(edits[i][2] in def) = 0 then raise exception '% is not the expected version (%)', edits[i][1], edits[i][2]; end if;
    execute replace(def, edits[i][2], edits[i][3]);
  end loop;
end $p$;

revoke execute on function private.placed(uuid, int), private.round_prizes(int) from public, anon, authenticated;
