// The workshops: each makes one of our goods by itself while the player is away, up to eight game days.
// Like main.js, the screen only shows what the server says; the counter that climbs is the server's own rule.
import { esc, fmt, icon, toast, sfx, left, clock } from "./ui.js";

const DAY = 6 * 36e5, MAX_DAYS = 8;
// one picture for each (the owner's), and a line saying what goes on inside
const ART = { 1: "ws-1", 2: "ws-2", 3: "ws-3", 4: "ws-4" };
const ABOUT = {
  1: "أنابيق وقوارير وسلال ورد وياسمين: بتقطّر عطور تتباع من تحت الترابيزة.",
  2: "رفوف مواتير وتروس وكاوتش، ومخرطة بتطلّع شرار طول الليل.",
  3: "ترابيزة بوردات ولحام وعدسة مكبّرة: موبايلات بتتجمّع حتة حتة.",
  4: "سير ودراعات آلية في مخزن على الميناء، بيطلّع أجهزة بالكراتين.",
};

// units waiting right now; the same sum the server does when they are collected
const waiting = (w, now = Date.now()) => Math.floor(Math.min(MAX_DAYS, Math.max(0, (now - new Date(w.since)) / DAY)) * w.per_day * (1 + 0.5 * (w.level - 1)) * (w.health / 100));
const due = (w, now = Date.now()) => Math.ceil(Math.min(MAX_DAYS, Math.max(0, (now - new Date(w.since)) / DAY)) * w.run_cost);

// g: what main.js lends us (api, state(), setState, act, ask, page, goodName, render)
export function createWorks(g) {
  let list = null;
  const S = () => g.state();
  const money = (n) => `<b class="num">${fmt(n)}$</b>`;
  const level = (w) => (S().level >= w.min_level ? "" : `بتتفتح في مستوى ${w.min_level}`);

  async function refresh() {
    list = await g.api.workshopBoard().catch(() => list);
  }

  function card(w) {
    const good = esc(g.goodName(w.good_id)), art = `<img class="ws-art" src="art/${ART[w.id]}.jpg" alt="${esc(w.name)}" loading="lazy">`, about = `<small class="ws-about">${ABOUT[w.id] || ""}</small>`;
    if (!w.owned) {
      const why = level(w) || (S().cash < w.price ? "فلوسك مش كفاية" : "");
      return `<div class="d-panel ws${level(w) ? " locked" : ""}">${art}<div class="ws-body"><h4>${esc(w.name)}</h4>${about}
        <small class="dim">بتنتج <b class="num">${fmt(w.per_day)}</b> ${good} في يوم اللعبة · تشغيلها ${money(w.run_cost)} في اليوم</small>
        <button class="mini claim" data-ws-buy="${w.id}" ${why ? "disabled" : ""}>${why || `اشتريها · ${fmt(w.price)}$`}</button></div></div>`;
    }
    const n = waiting(w), full = Date.now() - new Date(w.since) >= MAX_DAYS * DAY;
    const per = Math.floor(w.per_day * (1 + 0.5 * (w.level - 1)) * (w.health / 100));
    const free = g.perks().finish > 0;
    const up = w.next_at ? `<small class="dim">بتتطوّر · فاضل <b class="num" data-until="${w.next_at}">${clock(left(w.next_at))}</b></small>
        <button class="mini claim" data-ws-finish="${w.id}">خلّص دلوقتي · ${free ? "ببلاش من جوايزك" : `${w.finish_price} رصيد`}</button>`
      : w.level >= 3 ? '<small class="dim">آخر مستوى</small>'
      : `<button class="mini" data-ws-up="${w.id}" ${S().cash < w.upgrade_cost ? "disabled" : ""}>طوّرها · ${fmt(w.upgrade_cost)}$</button>`;
    return `<div class="d-panel ws mine">${art}<div class="ws-body"><h4>${esc(w.name)} <small>مستوى ${w.level}</small></h4>${about}
      <div class="ws-count"><b class="num" data-grow="${w.id}">${fmt(n)}</b><span>${good} مستنية${full ? " · الورشة وقفت، اجمع" : ""}</span></div>
      <small class="dim">${icon("factory")} ${fmt(per)} في يوم اللعبة · ${icon("wrench")} الصيانة <b class="num">${w.health}%</b> · تكلفة اللي اتعمل <b class="num" data-due="${w.id}">${fmt(due(w))}$</b></small>
      <div class="ws-act"><button class="mini claim" data-ws-collect="${w.id}" ${n ? "" : "disabled"}>اجمع الإنتاج</button>
        ${w.repair_cost > 0 ? `<button class="mini" data-ws-fix="${w.id}" ${S().cash < w.repair_cost ? "disabled" : ""}>صلّح · ${fmt(w.repair_cost)}$</button>` : ""}${up}</div></div></div>`;
  }

  function screen() {
    const head = (sub, body) => g.page("scene-projects", "factory", "بتشتغل وانت نايم", "الورش", sub, body);
    if (!list) return head("", '<p class="dim">مقدرناش نوصل للورش. جرّب تاني بعد شوية.</p><button class="mini" data-go="workshops">حدّث</button>');
    const mine = list.filter((w) => w.owned);
    const daily = mine.reduce((n, w) => n + w.run_cost, 0), spent = mine.reduce((n, w) => n + w.price + (w.level - 1 + (w.next_at ? 1 : 0)) * w.upgrade_cost, 0);
    return head(mine.length ? `عندك <b class="num">${mine.length}</b> من ${list.length}` : "لسه معندكش ورشة", `
      <p class="dim">الورشة بتنتج لوحدها لحد ${MAX_DAYS} أيام لعبة (يومين) وبعدها تقف. اجمع الإنتاج في المخزن وادفع تشغيلها، وبيعه من اليوم اللي بعده للتاجر أو للمركب.</p>
      ${list.map(card).join("")}
      <div class="ws-totals"><div><small>تكلفة اليوم</small><b class="num">${fmt(daily)}$</b></div><div><small>صرفت على الورش</small><b class="num">${fmt(spent)}$</b></div><div><small>عدد ورشك</small><b class="num">${mine.length}/${list.length}</b></div></div>
      <button class="mini" data-go="store">روح المخزن</button>`);
  }

  // called once a second while the screen is open
  function tick(root) {
    const now = Date.now();
    for (const w of list || []) {
      if (!w.owned) continue;
      const a = root.querySelector(`[data-grow="${w.id}"]`), b = root.querySelector(`[data-due="${w.id}"]`);
      if (a) a.textContent = fmt(waiting(w, now));
      if (b) b.textContent = fmt(due(w, now)) + "$";
      const collect = root.querySelector(`[data-ws-collect="${w.id}"]`);
      if (collect && collect.disabled && waiting(w, now)) collect.disabled = false;
    }
  }

  /* ---------- clicks ---------- */
  const run = (fn) => g.act(async () => { await fn(); await refresh(); });

  function wire(root) {
    const on = (sel, fn) => root.querySelectorAll(sel).forEach((el) => (el.onclick = () => fn(el.dataset)));
    const of = (id) => list.find((w) => w.id === Number(id));
    on("[data-ws-buy]", async (d) => {
      const w = of(d.wsBuy);
      if (await g.ask(`تشتري ${esc(w.name)}؟`, `<p>هتدفع ${money(w.price)}.</p>`, "اشتري", "لأ"))
        run(async () => { g.setState(await g.api.buyWorkshop(w.id)); sfx("cash"); toast(`${w.name} بقت بتاعتك`); });
    });
    on("[data-ws-collect]", (d) => run(async () => { const r = await g.api.collectWorkshop(Number(d.wsCollect)); g.setState(r.state); sfx("cash"); toast(`دخل المخزن ${fmt(r.units)} ${g.goodName(r.good_id)} · التشغيل ${fmt(r.cost)}$`); }));
    on("[data-ws-fix]", (d) => run(async () => { g.setState(await g.api.repairWorkshop(Number(d.wsFix))); sfx("join"); toast("الورشة رجعت 100%"); }));
    on("[data-ws-finish]", async (d) => {
      const w = of(d.wsFinish), free = g.perks().finish > 0;
      if (!free && w.finish_price > g.balance()) return toast("رصيدك مش كفاية.", false);
      if (await g.ask("تخلّص التطوير دلوقتي؟", free ? "<p>من جوايزك، ببلاش.</p>" : `<p>بـ <b class="num">${w.finish_price}</b> رصيد. معاك <b class="num">${fmt(g.balance())}</b>.</p>`, "خلّصه", "لأ"))
        run(async () => { const r = await g.api.finishWorkshop(w.id); g.setState(r.state); sfx("cash"); toast("التطوير خلص"); });
    });
    on("[data-ws-up]", async (d) => {
      const w = of(d.wsUp), days = w.level + 1;
      if (await g.ask(`تطوّر ${esc(w.name)}؟`, `<p>هتدفع ${money(w.upgrade_cost)}. إنتاجها يزيد 50% بعد <b class="num">${days}</b> ${days === 2 ? "يومين" : "أيام"} لعبة، وبتفضل شغالة. ولو مستعجل تقدر تخلّصه بالرصيد: ${w.level >= 2 ? 24 : 10}.</p>`, "طوّرها", "لأ"))
        run(async () => { g.setState(await g.api.upgradeWorkshop(w.id)); sfx("cash"); toast("التطوير بدأ"); });
    });
  }

  return { refresh, screen, tick, wire };
}
