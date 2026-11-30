// "شغل الرجالة": group robberies with the boss's men, for anyone without a real gang job. The men are made up
// (the computer), so one press runs it. Like main.js, the screen only shows what the server says.
import { esc, fmt, icon, toast, sfx, face, flag, suspense, fireworks } from "./ui.js";

const ENERGY = 20; // per run, same as the server's street_bots()
// who stands in the empty places: our own names and drawings, and each card says they are the boss's men
const MEN = [["ميمي السريع", "cap"], ["حسن القفل", "hat"], ["الواد بليه", "hood"], ["عم فتحي", "boss"], ["سمير الصامت", "pasha"]];

// g: what main.js lends us (api, me, state(), setState, act, ask, page, render)
export function createStreet(g) {
  let board = null, bots = null, last = null;
  const pick = {}; // heist id -> 1 or 5 times, as chosen on screen
  const S = () => g.state();

  async function refresh() {
    [board, bots] = await Promise.all([g.api.streetBoard().catch(() => board), g.api.botBoard().catch(() => bots)]);
  }

  const you = () => {
    const m = g.me();
    return `<div class="mate"><span class="p-face"><img class="avatar small" src="${face(m.class, m.female, m.avatar)}" alt=""></span><span><b>${flag(m.country)} ${esc(m.name)}</b><small>انت</small></span>${icon("check")}</div>`;
  };
  const man = ([name, art]) => `<div class="mate"><span class="p-face"><img class="avatar small" src="art/face-${art}.jpg" alt=""></span><span><b>${name}</b><small>من رجالة المعلّم</small></span>${icon("check")}</div>`;

  function heistCard(h) {
    const t = pick[h.id] || 1, b = bots.street[h.id], need = ENERGY * t;
    const why = !b.strong ? `قوة سرقتك قليلة. محتاج على الأقل ${Math.ceil(h.power / h.members / 2)}`
      : bots.left < t ? (bots.left ? `باقيلك ${bots.left} بس النهارده` : "خلصوا النهارده. استنى يوم اللعبة الجاي")
      : S().energy < need ? `محتاج ${need} طاقة` : "";
    const tab = (n, label) => `<button data-street-times="${n}" data-heist="${h.id}" class="${t === n ? "on" : ""}">${label}</button>`;
    return `<div class="d-panel heist${b.strong ? "" : " weak"}"><h4>${esc(h.name)} <small>${g.count(h.members, "أفراد", "أفراد")}</small></h4>
      <p class="dim">نصيبك <b class="num">${fmt((h.pay * t) / 2)}$</b> و<b class="num">${100 * t}</b> احترام${b.strong ? ` · فرصتكم <b class="num">${b.chance}%</b>` : ""}</p>
      <div class="g-tabs">${tab(1, "مرة")}${tab(5, "5 مرات")}</div>
      <div class="mates">${you()}${MEN.slice(0, h.members - 1).map(man).join("")}</div>
      <button class="big" data-street-bots="${h.id}" data-times="${t}" ${why ? "disabled" : ""}>${why || `اقبل ونفّذ · ${need} طاقة`}</button></div>`;
  }

  // on the robbery page: the way in
  function summary() {
    return `<button class="refill" data-go="street">${icon("users")}<span><b>شغل الرجالة</b><small>سرقات كبيرة مع رجالة المعلّم${bots ? ` · باقي ${bots.left} من 5 النهارده` : ""}</small></span></button>`;
  }

  function screen() {
    const head = (body) => g.page("scene-gang", "users", "مش لازم تبقى في شلّة", "شغل الرجالة", board && bots ? `قوة سرقتك <b class="num">${board.power}</b> · طاقتك <b class="num">${S().energy}</b> · باقي <b class="num">${bots.left}</b> من 5` : "", body);
    if (!board || !bots) return head('<p class="dim">مقدرناش نوصل للرجالة. جرّب تاني بعد شوية.</p><button class="mini" data-go="street">حدّث</button>');
    const res = !last ? "" : `<div class="res" style="--c:var(${last.success ? "--green" : "--blood"})"><span class="line">${last.success ? "السرقة نجحت!" : "السرقة باظت"}${last.times > 1 ? " · 5 مرات" : ""}</span>
      <div class="gains">${last.success ? `<span>الفلوس <b class="num" dir="ltr">+${fmt(last.share)}$</b></span><span>احترام <b class="num" dir="ltr">+${last.respect}</b></span>`
        : `<span>${last.jail_minutes ? `اتحجزت <b class="num">${last.jail_minutes}</b> دقيقة` : "من غير حجز"}</span>`}</div></div>`;
    return head(`${res}
      <p class="dim">رجالة المعلّم بيكمّلوا معاك العدد، فتقبل وتنفّذ على طول. 5 مرات في يوم اللعبة، ولو فشلت بتتحجز.</p>
      ${board.heists.map(heistCard).join("")}`);
  }

  /* ---------- clicks ---------- */
  const run = (fn) => g.act(async () => { await fn(); await refresh(); });

  function wire(root) {
    const on = (sel, fn) => root.querySelectorAll(sel).forEach((el) => (el.onclick = () => fn(el.dataset)));
    on("[data-street-times]", (d) => { pick[d.heist] = Number(d.streetTimes); g.render(); });
    on("[data-street-bots]", (d) => run(async () => {
      const h = board.heists.find((x) => x.id === Number(d.streetBots)), times = Number(d.times);
      let r;
      await suspense(h.name, bots.street[h.id].chance, async () => { r = await g.api.streetBots(h.id, times); });
      g.setState(r.state);
      last = r;
      if (r.success) { sfx("cash"); fireworks(); toast(`نجحت: +${fmt(r.share)}$`); }
      else { sfx(r.jail_minutes ? "jail-door" : "hit"); toast("السرقة فشلت", false); }
    }));
  }

  return { refresh, screen, summary, wire };
}
