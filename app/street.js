// Street crews: group robberies for anyone, with or without a gang. A board fills up, any member runs it.
// Like main.js, the screen only shows what the server says; every change is a server call.
import { esc, fmt, icon, toast, sfx, face, flag, suspense, fireworks } from "./ui.js";

const ENERGY = 20; // per run, same as the server's street_join()

// g: what main.js lends us (api, me, state(), setState, act, ask, page, render)
export function createStreet(g) {
  let board = null, last = null, bots = null;
  const pick = {}; // heist id -> 1 or 5 times, as chosen on screen
  const S = () => g.state();

  async function refresh() {
    [board, bots] = await Promise.all([g.api.streetBoard().catch(() => board), g.api.botBoard().catch(() => bots)]);
  }

  const timesOf = (h) => pick[h.id] ?? h.boards.find((b) => b.joined)?.times ?? 1;
  const seatCard = (p) => `<div class="mate"><span class="p-face"><img class="avatar small" src="${face(p.class, p.female, p.avatar)}" alt=""><i class="dot${p.online ? " on" : ""}"></i></span>
    <span><b>${flag(p.country)} ${esc(p.name)}</b><small>${esc(p.class)} · مستوى ${p.level}</small><small>احترام <span class="num">${fmt(p.respect)}</span></small></span>${icon("check")}</div>`;

  // the board itself: how full, who is in, and the one button that fits
  function crew(h, b) {
    const full = b.seats.length >= h.members, need = ENERGY * b.times;
    const action = b.joined
      ? `${full ? `<button class="big" data-street-run="${h.id}" data-times="${b.times}">نفّذ السرقة · فرصتكم ${b.chance}%</button>` : '<button class="big" disabled>مستنيين الباقي…</button>'}
         <button class="mini" data-street-leave="${h.id}" data-times="${b.times}">انسحب (طاقتك بترجع)</button>`
      : full ? '<p class="dim">العدد كمل. مستنيين حد منهم ينفّذ.</p>'
      : !h.strong ? `<p class="dim warn">قوة سرقتك <b class="num">${board.power}</b> قليلة. محتاج على الأقل <b class="num">${Math.ceil(h.power / h.members / 2)}</b>.</p>`
      : `<button class="big" data-street-join="${h.id}" data-times="${b.times}" ${S().energy < need ? "disabled" : ""}>${S().energy < need ? `محتاج ${need} طاقة` : `اقبل · ${need} طاقة`}</button>`;
    const empty = Array.from({ length: Math.max(0, h.members - b.seats.length) }, () => '<div class="mate empty">مستني…</div>').join("");
    return `<div class="bar crew-bar"><i style="width:${(b.seats.length / h.members) * 100}%;--c:var(--green)"></i></div>
      <p class="crew-count">المشاركين <b class="num">${b.seats.length}/${h.members}</b>${b.times > 1 ? " · هتتنفذ 5 مرات" : ""}</p>
      <div class="mates">${b.seats.map(seatCard).join("")}${empty}</div>${action}`;
  }

  // no crew? the boss's men take the empty places: half the money, less respect, five times in a game day
  function botButton(h, t) {
    const b = bots?.street?.[h.id];
    if (!b?.strong) return "";
    const need = ENERGY * t, why = bots.left < t ? (bots.left ? `باقيلك ${bots.left} بس النهارده` : "خلصوا النهارده. استنى يوم اللعبة الجاي") : S().energy < need ? `محتاج ${need} طاقة` : "";
    return `<button class="refill" data-street-bots="${h.id}" data-times="${t}" ${why ? "disabled" : ""}>${icon("users")}<span><b>كمّل برجالة المعلّم${t > 1 ? " · 5 مرات" : ""}</b>
      <small>${why || `فرصتك ${b.chance}% · ${fmt((h.pay * t) / 2)}$ و${100 * t} احترام · ${need} طاقة · باقي ${bots.left} من 5`}</small></span></button>`;
  }

  function heistCard(h) {
    const t = timesOf(h), b = h.boards.find((x) => x.times === t);
    const tab = (n, label) => {
      const x = h.boards.find((y) => y.times === n);
      return `<button data-street-times="${n}" data-heist="${h.id}" class="${t === n ? "on" : ""}">${label} <span class="num">${x.seats.length}/${h.members}</span>${x.joined ? " ✓" : ""}</button>`;
    };
    return `<div class="d-panel heist${h.strong ? "" : " weak"}"><h4>${esc(h.name)} <small>${h.members === 2 ? "لاعبين" : g.count(h.members, "لاعب", "لاعيبة")}</small></h4>
      <p class="dim">لكل واحد <b class="num">${fmt(h.pay * t)}$</b> و<b class="num">${h.respect * t}</b> احترام · القوة المطلوبة للكل <b class="num">${fmt(h.power)}</b></p>
      <div class="g-tabs">${tab(1, "مرة")}${tab(5, "5 مرات")}</div>${crew(h, b)}${b.joined ? "" : botButton(h, t)}</div>`;
  }

  // what happened to boards someone else ran while the player was away
  function news() {
    if (!board?.news?.length) return "";
    const rows = board.news.map((n) => `<div class="log-row"><span>${n.success ? "نجحت" : "باظت"}: <b>${esc(n.name)}</b>${n.times > 1 ? " ×5" : ""}</span><b class="num" style="color:var(${n.success ? "--green" : "--blood"})">${n.success ? `+${fmt(n.share)}$` : "0$"}</b></div>`).join("");
    return `<div class="d-panel docked"><h4>أخبار شللك</h4>${rows}<button class="mini" data-street-seen>تمام</button></div>`;
  }

  // on the robbery page: the way in, the news, and the boards this player already sits on
  function summary() {
    const mine = (board?.heists || []).flatMap((h) => h.boards.filter((b) => b.joined).map((b) => ({ h, b })));
    const rows = mine.map(({ h, b }) => `<div class="d-panel heist"><h4>${esc(h.name)} <small>شلّة شارع${b.times > 1 ? " · 5 مرات" : ""}</small></h4>${crew(h, b)}</div>`).join("");
    return `${news()}<button class="refill" data-go="street">${icon("users")}<span><b>شلل الشارع</b><small>سرقات مع ناس تانية، من غير ما تكون في شلّة</small></span></button>${rows}`;
  }

  function screen() {
    const head = (body) => g.page("scene-gang", "users", "مش لازم تبقى في شلّة", "شلل الشارع", board ? `قوة سرقتك <b class="num">${board.power}</b> · طاقتك <b class="num">${S().energy}</b>` : "", body);
    if (!board) return head('<p class="dim">مقدرناش نوصل لشلل الشارع. جرّب تاني بعد شوية.</p><button class="mini" data-go="street">حدّث</button>');
    const res = !last ? "" : `<div class="res" style="--c:var(${last.success ? "--green" : "--blood"})"><span class="line">${last.success ? "السرقة نجحت!" : "السرقة باظت"}${last.times > 1 ? " · 5 مرات" : ""}</span>
      <div class="gains">${last.success ? `<span>الفلوس <b class="num" dir="ltr">+${fmt(last.share)}$</b></span><span>احترام <b class="num" dir="ltr">+${last.respect}</b></span>`
        : `<span>${last.jail_minutes ? `اتحجزت <b class="num">${last.jail_minutes}</b> دقيقة` : "من غير حجز"}</span>`}</div></div>`;
    return head(`${res}${news()}
      <p class="dim">اقبل وادفع الطاقة، ولما العدد يكمل أي واحد من المشاركين ينفّذ. لو فشلت، اللي نفّذ بس بيتحجز. وتقدر تدخل 3 سرقات في نفس الوقت. ولو مفيش ناس، <b>كمّل برجالة المعلّم</b>: بتنفّذ لوحدك على طول بنص الفلوس.</p>
      ${board.heists.map(heistCard).join("")}`);
  }

  /* ---------- clicks ---------- */
  const run = (fn) => g.act(async () => { await fn(); await refresh(); });

  function wire(root) {
    const on = (sel, fn) => root.querySelectorAll(sel).forEach((el) => (el.onclick = () => fn(el.dataset)));
    on("[data-street-times]", (d) => { pick[d.heist] = Number(d.streetTimes); g.render(); });
    on("[data-street-join]", (d) => run(async () => { last = null; g.setState(await g.api.streetJoin(Number(d.streetJoin), Number(d.times))); sfx("join"); toast("دخلت في السرقة"); }));
    on("[data-street-leave]", (d) => run(async () => { g.setState(await g.api.streetLeave(Number(d.streetLeave), Number(d.times))); toast("انسحبت، وطاقتك رجعت"); }));
    on("[data-street-run]", (d) => run(async () => {
      const h = board.heists.find((x) => x.id === Number(d.streetRun)), times = Number(d.times), b = h.boards.find((x) => x.times === times);
      let r;
      await suspense(h.name, b.chance, async () => { r = await g.api.streetRun(h.id, times); });
      g.setState(r.state);
      last = r;
      pick[h.id] = times;
      if (r.success) { sfx("cash"); fireworks(); toast(`نجحت: +${fmt(r.share)}$`); }
      else { sfx(r.jail_minutes ? "jail-door" : "hit"); toast("السرقة فشلت", false); }
    }));
    on("[data-street-bots]", (d) => run(async () => {
      const h = board.heists.find((x) => x.id === Number(d.streetBots)), times = Number(d.times);
      let r;
      await suspense(h.name, bots.street[h.id].chance, async () => { r = await g.api.streetBots(h.id, times); });
      g.setState(r.state);
      last = r;
      pick[h.id] = times;
      if (r.success) { sfx("cash"); fireworks(); toast(`نجحت: +${fmt(r.share)}$`); }
      else { sfx(r.jail_minutes ? "jail-door" : "hit"); toast("السرقة فشلت", false); }
    }));
    on("[data-street-seen]", () => run(() => g.api.streetSeen()));
  }

  return { refresh, screen, summary, wire };
}
