// "شغل الرجالة": virtual crews for the big jobs, for anyone without a real gang job. Pick a crew, join it,
// accept (the energy is paid), run it, and go again. The other members are the computer. Like main.js, the screen
// only shows what the server says.
import { esc, fmt, icon, toast, failed, sfx, face, flag, suspense, fireworks } from "./ui.js";

const ENERGY = 20; // per time, same as the server's crew_accept()
// our own names and drawings; every card says these are the boss's men
const MEN = [["ميمي السريع", "cap"], ["حسن القفل", "hat"], ["الواد بليه", "hood"], ["عم فتحي", "boss"], ["سمير الصامت", "pasha"]];
const CREWS = { 1: ["ولاد البلد", "صقور الحارة"], 2: ["ديابة الطريق", "رجالة الفجر"], 3: ["أصحاب الشطارة", "العفاريت"], 4: ["ولاد الدهب", "الإيد الخفيفة"], 5: ["رجالة الرصيف", "قروش الميناء"], 6: ["نسور البرج", "الكبار"] };
const crewName = (id, times) => CREWS[id]?.[times === 5 ? 1 : 0] || "رجالة المعلّم";

// g: what main.js lends us (api, me, state(), setState, act, ask, page, render)
export function createStreet(g) {
  let board = null, bots = null, browsing = false, last = null;
  const S = () => g.state();

  async function refresh() {
    [board, bots] = await Promise.all([g.api.streetBoard().catch(() => board), g.api.botBoard().catch(() => bots)]);
  }
  // the crew I belong to is kept by the server, so leaving the page and coming back finds it
  const mine = () => bots?.member;
  const inCrew = (id, times) => mine()?.heist === id && mine()?.times === times;
  const seated = (id, times) => !!bots?.seats?.some((x) => x.heist === id && x.times === times);
  const heistOf = (id) => board?.heists.find((h) => h.id === id);

  /* ---------- the list: two crews for every job ---------- */
  function crewCard(h, times) {
    const b = bots.street[h.id], line = (ic, text, cls = "") => `<span class="vc-line${cls}">${icon(ic)} ${text}</span>`;
    const lock = b.locked === "level" ? `بتتفتح في مستوى ${b.min_level}` : b.locked === "day" ? `بتتفتح يوم ${b.from_day} في الجولة` : "";
    return `<div class="vc-card${lock ? " locked" : ""}"><h5>${crewName(h.id, times)} <i class="vc-x">${times}x</i></h5>
      ${lock ? line("lock", lock, " need") : ""}
      <span class="dim">الأعضاء: <b class="num">${h.members - 1}/${h.members}</b></span>
      ${line("rotate-cw", times > 1 ? "ينفّذ السرقة 5 مرات ورا بعض" : "ينفّذ السرقة مرة واحدة")}
      ${line("zap", `${ENERGY * times} طاقة لما تقبل`)}
      ${line("target", `محتاج قوة سرقة ${fmt(b.need)} على الأقل`, b.strong ? "" : " bad")}
      ${b.strong ? "" : line("triangle-alert", `قوتك ${fmt(board.power)}، لسه قليلة`, " bad")}
      ${line("banknote", `${fmt(b.share)}$ لكل مرة`)}
      ${line("biceps-flexed", "نقطة مهارة لكل مرة")}
      <button class="mini${inCrew(h.id, times) ? " claim" : ""}" data-crew="${h.id}" data-times="${times}" ${b.strong && !lock ? "" : "disabled"}>${lock ? "مقفولة" : inCrew(h.id, times) ? "انت عضو · ادخل" : "انضم"}</button></div>`;
  }

  /* ---------- one crew: how full it is, who is in, accept then run ---------- */
  const you = (inside) => {
    const m = g.me();
    return `<div class="mate${inside ? "" : " waiting"}"><span class="p-face"><img class="avatar small" src="${face(m.class, m.female, m.avatar)}" alt=""></span><span><b>${flag(m.country)} ${esc(m.name)}</b><small>انت · مستوى ${S().level}</small></span>${inside ? icon("check") : ""}</div>`;
  };
  const man = ([name, art]) => `<div class="mate"><span class="p-face"><img class="avatar small" src="art/face-${art}.jpg" alt=""></span><span><b>${name}</b><small>من رجالة المعلّم</small></span>${icon("check")}</div>`;

  function result() {
    if (!last) return "";
    const skills = [last.arm ? `دراع +${last.arm}` : "", last.brain ? `عقل +${last.brain}` : ""].filter(Boolean);
    return `<div class="res" style="--c:var(${last.success ? "--green" : "--blood"})"><span class="line">${last.success ? "السرقة نجحت!" : "السرقة باظت"}${last.times > 1 ? " · 5 مرات" : ""}</span>
      <div class="gains">${last.success ? `<span>الفلوس <b class="num" dir="ltr">+${fmt(last.share)}$</b></span>${skills.map((x) => `<span>${x}</span>`).join("")}`
        : `<span>${last.jail_minutes ? `اتحجزت <b class="num">${last.jail_minutes}</b> دقيقة` : "من غير حجز"}</span>`}</div></div>`;
  }

  function crewView(h, times) {
    const inside = seated(h.id, times), n = inside ? h.members : h.members - 1, pct = Math.round((n / h.members) * 100), need = ENERGY * times;
    const action = inside
      ? `<button class="big" data-crew-run="${h.id}" data-times="${times}">نفّذ السرقة · فرصتكم ${bots.street[h.id].chance}%</button><button class="mini" data-crew-leave="${h.id}" data-times="${times}">انسحب من السرقة دي (طاقتك بترجع)</button>`
      : `<button class="big" data-crew-accept="${h.id}" data-times="${times}" ${S().energy < need ? "disabled" : ""}>${S().energy < need ? `الطاقة مش كفاية (محتاج ${need})` : `اقبل · ${need} طاقة`}</button>`;
    return `<div class="d-panel heist"><h4>${crewName(h.id, times)} <small>${esc(h.name)}</small></h4>
        <div class="bar crew-bar vc-bar"><i style="width:${pct}%;--c:var(--green)"></i></div>
        <p class="crew-count">المشاركين <b class="num">${n}/${h.members}</b>${times > 1 ? " · هتتنفذ 5 مرات" : ""}</p>
        ${action}${result()}
        <div class="mates">${MEN.slice(0, h.members - 1).map(man).join("")}${you(inside)}</div>
        <button class="mini" data-crew-quit>سيب العصابة</button></div>`;
  }

  // my crew's board, wherever it is shown
  function myCrew() {
    const m = mine(), h = m && heistOf(m.heist);
    return h ? crewView(h, m.times) : "";
  }

  // on the robbery page, next to the refill: the way in, and my crew's board so there is no need to leave
  function summary() {
    return `<button class="refill" data-go="street">${icon("users")}<span><b>شغل الرجالة</b><small>${mine() ? "كل العصابات" : "سرقات كبيرة مع رجالة المعلّم"}</small></span></button>${myCrew()}`;
  }

  function screen() {
    const head = (body) => g.page("scene-gang", "users", "مش لازم تبقى في شلّة", "شغل الرجالة", board && bots ? `قوة سرقتك <b class="num">${board.power}</b> · طاقتك <b class="num">${S().energy}</b>` : "", body);
    if (!board || !bots) return head('<p class="dim">مقدرناش نوصل للرجالة. جرّب تاني بعد شوية.</p><button class="mini" data-go="street">حدّث</button>');
    if (mine() && !browsing && myCrew()) return head(`<button class="mini" data-crew-browse>كل العصابات</button>${g.refill()}${myCrew()}`);
    return head(`<p class="dim">اختار عصابة، وانضم، واقبل، ونفّذ. الباقي من رجالة المعلّم، ولو فشلت بتتحجز والطاقة مترجعش.</p>
      ${board.heists.map((x) => `<div class="vc-job"><h4>${esc(x.name)}</h4><div class="vc-grid">${crewCard(x, 1)}${crewCard(x, 5)}</div></div>`).join("")}`);
  }

  /* ---------- clicks ---------- */
  const run = (fn) => g.act(async () => { await fn(); await refresh(); });

  function wire(root) {
    const on = (sel, fn) => root.querySelectorAll(sel).forEach((el) => (el.onclick = () => fn(el.dataset)));
    on("[data-crew]", async (d) => {
      const id = Number(d.crew), times = Number(d.times);
      if (inCrew(id, times)) { browsing = false; g.render(); return scrollTo(0, 0); }
      const warn = times > 1 ? `<p>العصابة دي بتنفّذ السرقة <b>5 مرات ورا بعض</b>. لما تقبل هتدفع <b class="num">${ENERGY * times}</b> طاقة مقدم، ولو السرقة فشلت مترجعش.</p>` : "";
      const other = mine() ? "<p>هتسيب عصابتك الحالية.</p>" : "";
      if ((warn || other) && !(await g.ask("تنضم؟", warn + other, "انضم", "لأ"))) return;
      run(async () => { g.setState(await g.api.crewJoin(id, times)); browsing = false; last = null; sfx("join"); scrollTo(0, 0); });
    });
    on("[data-crew-browse]", () => { browsing = true; g.render(); });
    on("[data-crew-quit]", () => run(async () => { g.setState(await g.api.crewQuit()); last = null; browsing = false; toast("سبت العصابة"); }));
    on("[data-crew-accept]", (d) => run(async () => { last = null; g.setState(await g.api.crewAccept(Number(d.crewAccept), Number(d.times))); sfx("join"); }));
    on("[data-crew-leave]", (d) => run(async () => { g.setState(await g.api.crewLeave(Number(d.crewLeave), Number(d.times))); toast("انسحبت، وطاقتك رجعت"); }));
    on("[data-crew-run]", (d) => run(async () => {
      const id = Number(d.crewRun), times = Number(d.times);
      let r;
      await suspense(heistOf(id).name, bots.street[id].chance, async () => { r = await g.api.crewRun(id, times); });
      g.setState(r.state);
      last = r;
      if (r.success) { sfx("cash"); fireworks(); toast(`نجحت: +${fmt(r.share)}$`); }
      else { failed(r.jail_minutes); toast("السرقة فشلت", false); }
    }));
  }

  return { refresh, screen, summary, wire };
}
