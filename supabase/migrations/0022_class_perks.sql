-- Each character has its own edge (owner, 2026-11-29), as in the first design. Training already gives +20% in one skill.
-- The existing functions are patched in place: each replace must find its text or the migration fails.

create table public.class_perks (
  class text primary key,
  difficulty text not null,
  note text not null,
  chance_mult numeric not null default 1,   -- robbery success
  gear_mult numeric not null default 1,     -- weapon and armour power
  income_mult numeric not null default 1,   -- projects
  sell_mult numeric not null default 1,     -- selling goods
  bail_mult numeric not null default 1,
  price_mult numeric not null default 1     -- cafe and restaurant
);
alter table public.class_perks enable row level security;
create policy read_perks on public.class_perks for select to authenticated using (true);
revoke all on public.class_perks from anon, authenticated;
grant select on public.class_perks to authenticated;
insert into public.class_perks values
  ('الحرامي', 'سهل',   'فرصتك في كل سرقة أعلى 10%، والعقل بيتمرّن أسرع.',              1.10, 1,    1,    1,    1,   1),
  ('البلطجي', 'متوسط', 'السلاح والدرع معاك أقوى 25%، والدراع بيتمرّن أسرع.',            1,    1.25, 1,    1,    1,   1),
  ('التاجر',  'صعب',   'دخل المشاريع أعلى 15%، وبتبيع البضاعة أغلى 5%.',                1,    1,    1.15, 1.05, 1,   1),
  ('المخلّص', 'متوسط', 'الكفالة أرخص 40%، والقهوة والمطعم أرخص 10%.',                   1,    1,    1,    1,    0.6, 0.9);

create function private.perk(uid uuid) returns public.class_perks
language sql stable security definer set search_path = '' as $$
  select k.* from public.profiles p join public.class_perks k on k.class = p.class where p.id = uid
$$;
revoke execute on function private.perk(uuid) from public, anon, authenticated;

create function private.patch(fn regprocedure, old text, new text) returns void
language plpgsql set search_path = '' as $f$
declare def text := pg_get_functiondef(fn);
begin
  if position(old in def) = 0 then raise exception 'patch text not found in %: %', fn, old; end if;
  execute replace(def, old, new);
end $f$;

select private.patch('public.rob(int)', 'into weapon, armor;', 'into weapon, armor;
  weapon := round(weapon * (private.perk(s.player_id)).gear_mult);
  armor := round(armor * (private.perk(s.player_id)).gear_mult);');
select private.patch('public.rob(int)', '* ev.chance_mult)));', '* ev.chance_mult * (private.perk(s.player_id)).chance_mult)));');
select private.patch('public.order_item(int)', 'm.price * e.price_mult)', 'm.price * e.price_mult * (private.perk(s.player_id)).price_mult)');
select private.patch('public.fill_up(int)', 'm.price * e.price_mult)', 'm.price * e.price_mult * (private.perk(s.player_id)).price_mult)');
select private.patch('public.pay_bail()', '* 150);', '* 150);
  cost := ceil(cost * (private.perk(s.player_id)).bail_mult);');
select private.patch('public.collect_projects()', 'total := daily * greatest(days, 0);', 'total := round(daily * greatest(days, 0) * (private.perk(s.player_id)).income_mult);');
select private.patch('public.sell_goods(int)', 'else 0.95 end);', 'else 0.95 end * (private.perk(s.player_id)).sell_mult);');
select private.patch('public.market()', 'else 0.95 end)::int', 'else 0.95 end * (private.perk(s.player_id)).sell_mult)::int');

drop function private.patch(regprocedure, text, text);
