// The Capo, phase 1. The screens only show what the server says; nothing here changes money or energy.
// window.CAPO_API lets a local test swap in a fake server.
import { esc, fmt, left, clock, face, icon, drawIcons, sfx, soundEnabled, toggleSound, toast, suspense, fireworks, COUNTRIES, flag, EFFECTS, nameTag } from "./ui.js";

const api = window.CAPO_API || (await import("./api.js")).api;
const root = document.getElementById("app");

const CLASSES = ["الحرامي", "البلطجي", "التاجر", "المخلّص"];
const DISTRICTS = { hara: "الحارة القديمة", port: "الميناء", towers: "الأبراج", black: "السوق السودا", desert: "أطراف الصحرا" };
// [screen or "" while not built yet, picture, focus, label]
const TILES = [
  ["home", "district-hara", "50% 60%", "الرئيسية"], ["rob", "district-desert", "50% 40%", "السرقة"], ["cafe", "scene-cafe", "50% 60%", "القهوة"],
  ["food", "scene-elders", "20% 60%", "المطعم"], ["rank", "district-towers", "50% 45%", "الترتيب"], ["players", "district-port", "50% 60%", "اللاعيبة"],
  ["", "scene-gym", "50% 40%", "التدريب"], ["", "scene-clinic", "50% 45%", "العيادة"], ["", "scene-arena", "50% 55%", "الحلبة"],
  ["", "scene-workshop", "65% 60%", "الورشة"], ["", "scene-projects", "50% 60%", "المشاريع"], ["", "scene-bank", "55% 70%", "البنك"],
  ["", "district-black", "50% 55%", "العالم السفلي"], ["", "scene-city", "45% 45%", "المدينة"], ["", "scene-gang", "50% 55%", "الشلّة"],
];

let me = null, state = null, round = null, ops = [], menu = [], ranks = [];
let screen = "home", last = null, busy = false;
// robbery picker: filter, chosen operation (remembered on this device), list open, use all energy
let filter = "all", chosen = 0, listOpen = false, useAll = false;
try { chosen = Number(localStorage.getItem("capo-op")) || 0; useAll = localStorage.getItem("capo-all") === "1"; } catch { /* private window */ }
const remember = () => { try { localStorage.setItem("capo-op", chosen); localStorage.setItem("capo-all", useAll ? "1" : "0"); } catch { /* private window */ } };
// shown above the money after a successful job. Written for this game, nothing borrowed
const WIN_LINES = [
  "الله ينوّر! الحتة كلها لسه مخدتش بالها 😎",
  "ولا من شاف ولا من دري!",
  "دخلة بإيد فاضية، وخرجة بالرزمة 💸",
  "الشاويش لسه بيشرب في الشاي ☕",
  "شغل معلّمين على أصوله!",
  "ولا حتى الباب عمل صوت 🚪",
  "النهارده الحظ قاعد معاك على القهوة!",
];
let lastLine = "";
const winLine = () => (lastLine = WIN_LINES.filter((l) => l !== lastLine)[Math.floor(Math.random() * (WIN_LINES.length - 1))]);
const RISK = { hara: "خطر قليل", port: "خطر متوسط", towers: "خطر عالي", black: "خطر متوسط", desert: "خطر عالي" };
const DISTRICT_COLOR = { hara: "#C8794A", port: "#5B8DB8", towers: "#D4A24C", black: "#8E6BB8", desert: "#7FA36A" };
const picked = { cls: "الحرامي", female: false, name: "", age: "", country: "EG" };

// same formulas as the server, used only to label buttons
const chanceOf = (o) => Math.max(5, Math.min(100, Math.round(((state.skill_arm + state.skill_brain) / o.power) * 100)));
const bailCost = () => Math.max(100, Math.ceil(left(state.jail_until) / 60) * 150);
const chanceColor = (c) => (c >= 70 ? "var(--green)" : c >= 40 ? "var(--lamp)" : "var(--blood)");
const roundDay = () => (round ? Math.max(1, Math.min(21, Math.floor((Date.now() - new Date(round.starts_at)) / 864e5) + 1)) : 1);
const roundOver = () => round && Date.now() >= new Date(round.ends_at);
const bestOp = () => ops.filter((o) => o.energy <= state.energy && chanceOf(o) >= 70).sort((a, b) => b.power * b.energy - a.power * a.energy)[0];

/* ---------- actions: one at a time, errors in plain words ---------- */
async function act(fn) {
  if (busy) return;
  busy = true;
  root.querySelectorAll("button").forEach((b) => (b.disabled = true));
  try { await fn(); }
  catch (e) {
    toast(e.message, false);
    if (me && !me.isNew) state = await api.state().catch(() => state);
  }
  busy = false;
  render();
}

async function boot() {
  try {
    const session = await api.session();
    if (!session) { me = null; return render(); }
    me = (await api.profile(session.user.id)) || { id: session.user.id, isNew: true };
    if (!me.isNew) {
      [state, ops, menu, ranks] = await Promise.all([api.state(), api.operations(), api.menu(), api.leaderboard()]);
      round = (await api.rounds())[0];
    }
    render();
  } catch (e) {
    root.innerHTML = `<div class="au"><div class="au-box"><p>${esc(e.message)}</p><button class="big" id="again">جرّب تاني</button></div></div>`;
    document.getElementById("again").onclick = boot;
  }
}

function go(to) {
  screen = to;
  last = null;
  scrollTo(0, 0);
  if (to === "rank" || to === "home" || to === "players") act(async () => { ranks = await api.leaderboard(); }).then(showScreen);
  else { render(); showScreen(); }
}
// on a phone the numbers fill the first screenful, so jump to the place that was opened
function showScreen() {
  if (innerWidth < 900 && screen !== "home") document.querySelector(".ptiles")?.scrollIntoView({ block: "start" });
}

// one robbery, or one after another while there is energy; the server decides every single one
async function rob(id, all = false) {
  const o = ops.find((x) => x.id === id);
  if (busy || !o) return;
  const times = all ? Math.floor(state.energy / o.energy) : 1;
  await act(async () => {
    screen = "rob";
    chosen = o.id;
    listOpen = false;
    remember();
    const total = { op: o.name, times: 0, wins: 0, reward: 0, arm: 0, brain: 0, jail: 0 };
    const attempt = async () => {
      const r = await api.rob(id);
      state = r.state;
      total.times++;
      if (r.success) { total.wins++; total.reward += r.reward; total[r.skill]++; }
      total.jail = r.jail_minutes;
      return r;
    };
    await suspense(o.name, chanceOf(o), async () => {
      await attempt();
      try { while (total.times < times && !total.jail && state.energy >= o.energy) await attempt(); }
      catch (e) { toast(e.message, false); } // keep what already happened
    });
    total.line = total.wins ? winLine() : "";
    last = total;
    if (total.wins) {
      sfx("cash");
      if (total.reward >= 2000) fireworks();
      toast("نجحت: +" + fmt(total.reward) + "$");
    }
    if (total.wins < total.times) {
      sfx(total.jail ? "jail-door" : "hit");
      if (!total.wins) toast("العملية فشلت", false);
    }
  });
  document.querySelector(".res, .center-box")?.scrollIntoView({ block: "center" });
}

/* ---------- sign in and first visit ---------- */
function authScreen() {
  return `<div class="au"><div class="au-box">
    <img class="logo" src="art/logo-square.jpg" alt="The Capo">
    <h1 dir="ltr">The Capo</h1><p class="dim">بلد المعلّمين مستنياك</p>
    <button class="big" data-google>الدخول بحساب جوجل</button>
    <p class="dim">أو لينك على الإيميل، من غير باسورد</p>
    <form id="mail"><input id="email" type="email" required placeholder="name@example.com" dir="ltr" aria-label="الإيميل" autocomplete="email">
      <button class="big alt" type="submit">ابعت اللينك</button></form>
    <p class="dim">لعبة مجانية على الموبايل والكمبيوتر: عصابات في مدينة خيالية، سرقة وشلّة وترتيب. من سن 16.</p>
    <p class="dim">بدخولك إنت موافق على <a href="terms.html">شروط اللعب</a> و<a href="privacy.html">سياسة الخصوصية</a>.</p>
  </div></div>`;
}

// age is private (only the flag is shown to others)
const detailsFields = () => `<label class="field">السن<input id="age" type="number" inputmode="numeric" min="16" max="99" required value="${esc(picked.age)}" placeholder="مثلًا: 25"></label>
  <label class="field">الدولة<select id="country">${Object.entries(COUNTRIES).map(([k, v]) => `<option value="${k}" ${picked.country === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
  <p class="dim">علم دولتك بيظهر جنب اسمك. سنك مبيظهرش لأي حد. اللعبة من سن 16.</p>`;

function completeScreen() {
  return `<div class="au"><div class="au-box">
    <h2>كمّل بياناتك</h2><p class="dim">محتاجينها مرة واحدة بس.</p>
    <img class="logo" src="${face(me.class, me.female)}" alt=""><b>${esc(me.name)}</b>
    <form id="details">${detailsFields()}<button class="big" type="submit">احفظ</button></form>
    <button class="mini" data-out>خروج</button>
  </div></div>`;
}

function createScreen() {
  return `<div class="au"><div class="au-box">
    <h2>اسمك في البلد</h2>
    <img class="logo" src="${face(picked.cls, picked.female)}" alt="">
    <div class="g-tabs center">${CLASSES.map((c) => `<button data-cls="${c}" class="${picked.cls === c ? "on" : ""}">${c}</button>`).join("")}</div>
    <div class="g-tabs center"><button data-sex="m" class="${picked.female ? "" : "on"}">صورة راجل</button><button data-sex="f" class="${picked.female ? "on" : ""}">صورة ست</button></div>
    <form id="new"><input id="name" minlength="3" maxlength="16" required placeholder="مثلًا: ابن الحارة" value="${esc(picked.name)}" aria-label="الاسم">
      ${detailsFields()}
      <button class="big" type="submit">ادخل البلد</button></form>
    <button class="mini" data-out>خروج</button>
  </div></div>`;
}

/* ---------- the frame around every screen ---------- */
function topBar() {
  const menuItem = (k, label) => `<button data-go="${k}" class="${screen === k ? "on" : ""}">${label}</button>`;
  return `<nav class="d-nav">
    <button class="d-logo" data-go="home"><img src="art/logo-square.jpg" alt=""><bdi>The Capo</bdi></button>
    <div class="d-menu">${menuItem("home", "الرئيسية")}${menuItem("rob", "السرقة")}${menuItem("cafe", "القهوة")}${menuItem("food", "المطعم")}${menuItem("rank", "الترتيب")}${menuItem("players", "اللاعيبة")}</div>
    <span class="d-round">الجولة الأولى · <b class="num">يوم ${roundDay()} من 21</b></span>
    <button class="round-btn" data-sound aria-label="${soundEnabled() ? "اقفل الصوت" : "شغّل الصوت"}">${icon(soundEnabled() ? "volume-2" : "volume-x")}</button>
    <button class="round-btn" data-out aria-label="خروج">${icon("log-out")}</button>
  </nav>`;
}

function hud() {
  const bar = (label, value, max, color) => `<div><span>${label}</span><div class="bar"><i style="width:${(value / max) * 100}%;--c:${color}"></i></div><b class="num">${value}/${max}</b></div>`;
  const stat = (label, value) => `<div><dt>${label}</dt><dd class="num">${value}</dd></div>`;
  return `<header class="d-hud">
    <div class="d-me"><img class="avatar" src="${face(me.class, me.female)}" alt=""><button class="me-name" data-go="players" title="غيّر تأثير اسمك"><b>${nameTag(me.name, me.name_effect)}</b><small>مستوى ${state.level} · ${me.class}</small></button></div>
    <div class="d-bars">${bar("الطاقة", state.energy, state.max_energy, "var(--lamp)")}${bar("الشبع", state.fullness, 100, "var(--green)")}${bar("الصحة", state.health, 100, "var(--blue)")}</div>
    <dl class="d-stats">${stat("الفلوس", fmt(state.cash) + "$")}${stat("الاحترام", fmt(state.respect))}${stat("دراع", state.skill_arm)}${stat("عقل", state.skill_brain)}${stat("كاريزما", state.skill_charisma)}${stat("الكوبونات", state.coupons + "/" + state.max_coupons)}</dl>
  </header>`;
}

// on a phone the numbers scroll away, so a slim bar keeps energy, fullness and cash in sight
function miniBar() {
  const meter = (ic, label, value, max, color) => `<div class="m-meter" aria-label="${label} ${value} من ${max}">${icon(ic)}<div class="bar"><i style="width:${(value / max) * 100}%;--c:${color}"></i></div><b class="num">${value}/${max}</b></div>`;
  return `<div class="m-bar">${meter("zap", "الطاقة", state.energy, state.max_energy, "var(--lamp)")}${meter("soup", "الشبع", state.fullness, 100, "var(--green)")}<b class="num m-cash">${fmt(state.cash)}$</b></div>`;
}
let hudWatch;
function watchHud() {
  hudWatch?.disconnect();
  const hud = root.querySelector(".d-bars"), bar = root.querySelector(".m-bar");
  if (!hud || !bar) return;
  const place = () => bar.classList.toggle("show", hud.getBoundingClientRect().bottom < 8);
  hudWatch = new IntersectionObserver(place, { threshold: [0, 0.05, 0.1] });
  hudWatch.observe(hud);
  place();
}

const tiles = () => `<nav class="ptiles" aria-label="أماكن البلد">${TILES.map(([k, art, pos, label]) => k
  ? `<button class="ptile${screen === k ? " on" : ""}" data-go="${k}"><img src="art/${art}.jpg" style="object-position:${pos}" alt=""><span>${label}</span></button>`
  : `<button class="ptile soon" data-soon="${label}"><img src="art/${art}.jpg" style="object-position:${pos}" alt=""><em>قريب</em><span>${label}</span></button>`).join("")}</nav>`;

const dock = () => {
  const item = (k, ic, label) => `<button data-go="${k}" class="${screen === k ? "on" : ""}">${icon(ic)}${label}</button>`;
  return `<nav class="b-dock">${item("home", "newspaper", "الرئيسية")}${item("cafe", "coffee", "القهوة")}
    <button class="fab" data-go="rob">اسرق</button>${item("food", "soup", "المطعم")}${item("rank", "trophy", "الترتيب")}</nav>`;
};

// portrait art beside the content on computers, a banner on phones
const page = (art, ic, kicker, title, sub, content) => `<section class="page"><img class="scene" src="art/${art}.jpg" alt="">
  <div class="content"><div class="g-head"><div class="q-sign">${icon(ic)}</div><div><span class="title">${kicker}</span><h2>${title}</h2><div class="sub">${sub}</div></div></div>${content}</div></section>`;

/* ---------- screens ---------- */
function homeScreen() {
  const best = bestOp();
  const card = (to, art, tag, title, text, cls = "") => `<button class="nc${cls}" data-go="${to}"><img class="nc-img" src="art/${art}.jpg" alt=""><span class="nc-txt"><small>${tag}</small><b>${title}</b><span>${text}</span></span><i class="nc-go">‹</i></button>`;
  const top = ranks[0];
  return `<div class="home">
    <article class="paper">
      <div class="news-mast"><h3>جريدة البلد</h3><small>دوس على أي خبر تروح لمكانه</small></div>
      <div class="nc-grid">
        ${card("rank", "scene-elders", "الترتيب", top ? `الأول دلوقتي: ${esc(top.name)}` : "لسه مفيش ترتيب", top ? `${fmt(top.respect)} احترام · في الترتيب ${ranks.length} ${ranks.length > 2 && ranks.length <= 10 ? "لاعيبة" : "لاعب"}` : "أول سرقة ناجحة بتحطك فيه", " wide shine")}
        ${card("rob", "district-towers", "السرقة", "30 عملية في 5 أحياء", "كل نجاح بيزوّد فلوسك واحترامك")}
        ${card("cafe", "scene-cafe", "القهوة", "الطاقة خلصت؟", "15 مشروب، كل طلب بكوبون")}
        ${card("food", "scene-elders", "المطعم", "أكلة تشحن أكتر", "15 أكلة بالفلوس، بس بتشبّع")}
        ${card("rank", "scene-city", "الجولة", `يوم ${roundDay()} من 21`, "في الآخر الترتيب بيتحسم")}
      </div>
    </article>
    <aside class="side">
      <button class="go-rob" data-go="rob" ${best ? `data-quick="${best.id}"` : ""}><span>روح اسرق</span><small>${best ? `${esc(best.name)} · فرصتك ${chanceOf(best)}% · طاقتك ${state.energy}/${state.max_energy}` : "شوف العمليات اللي تناسب طاقتك"}</small></button>
      <div class="d-panel"><h4>أول 3 <small>بالاحترام</small></h4>${ranks.slice(0, 3).map(rankRow).join("") || '<p class="dim">لسه مفيش لاعيبة.</p>'}</div>
      <div class="d-panel"><h4>لسه جاي</h4><p class="dim">التدريب، والبنك، والعيادة، والورشة، والشلّة. المربعات المقفولة فوق هتفتح مرحلة ورا مرحلة.</p></div>
    </aside></div>`;
}

function jailScreen() {
  return page("scene-jail", "siren", "قسم شرطة الحارة", "انت في الحجز", "مفيش سرقة ولا طلبات لحد ما تخرج",
    `${resultCard()}<div class="d-panel center-box lose"><small>فاضل على خروجك</small><span class="timer num" data-until="${state.jail_until}">${clock(left(state.jail_until))}</span></div>
     <button class="big" data-bail ${state.cash < bailCost() ? "disabled" : ""}>ادفع الكفالة · ${fmt(bailCost())}$</button>
     <p class="dim">السعر بيقل كل ما الوقت يعدي.</p>`);
}

function resultCard() {
  if (!last) return "";
  const ok = last.wins > 0;
  const c = ok ? "var(--green)" : "var(--blood)";
  const chip = (text) => `<span>${text}</span>`;
  const gains = [
    ok ? chip(`الفلوس <b class="num" dir="ltr">+${fmt(last.reward)}$</b>`) : "",
    last.arm ? chip(`دراع <b class="num" dir="ltr">+${last.arm}</b>`) : "",
    last.brain ? chip(`عقل <b class="num" dir="ltr">+${last.brain}</b>`) : "",
    last.jail ? chip(`اتحجزت <b class="num">${last.jail}</b> دقيقة`) : last.wins < last.times ? chip("انت جديد: من غير حجز") : "",
  ].join("");
  const headline = last.times > 1 ? `${last.wins} نجحت من ${last.times}` : ok ? "العملية نجحت" : "العملية فشلت";
  return `<div class="res ${ok ? "" : "shake"}" style="--c:${c}"><span class="line">${headline} · ${esc(last.op)}</span>${last.line ? `<p class="win-line">${last.line}</p>` : ""}<div class="gains">${gains}</div></div>`;
}

/* ---------- the robbery picker, as approved in the prototype ---------- */
const average = (o) => o.power * o.energy * 3;
const FILTERS = [["all", "الكل"], ["can", "تقدر عليها دلوقتي"], ["sure", "مضمونة"], ...Object.entries(DISTRICTS)];
const filtered = () => ops
  .filter((o) => filter === "all" || (filter === "can" ? o.energy <= state.energy : filter === "sure" ? chanceOf(o) >= 100 : o.district === filter))
  .sort((a, b) => chanceOf(b) - chanceOf(a) || average(b) - average(a));
function opLine(o, starred) {
  const c = chanceOf(o);
  return `<span class="chance" style="--c:${chanceColor(c)}">فرصتك ${c}%</span><span class="op-text"><b>${starred ? "★ " : ""}${esc(o.name)}</b>
    <small><span style="color:${DISTRICT_COLOR[o.district]}">${DISTRICTS[o.district]}</span> · ${icon("zap")} ${o.energy} · ${icon("biceps-flexed")} ${o.power} · حوالي ${fmt(average(o))}$</small></span>`;
}

function robScreen() {
  const list = filtered();
  const sure = ops.filter((o) => chanceOf(o) >= 100 && o.energy <= state.energy).sort((a, b) => average(b) - average(a))[0];
  const op = list.find((o) => o.id === chosen) || list.find((o) => o === sure) || list[0];
  const times = op ? Math.floor(state.energy / op.energy) : 0;
  const art = ["all", "can", "sure"].includes(filter) ? "district-" + (op?.district || "hara") : "district-" + filter;
  const picker = op ? `
    <button class="pick${listOpen ? " open" : ""}" data-open aria-expanded="${listOpen}">${opLine(op, op === sure)}<i class="arrow">${listOpen ? "▲" : "▼"}</i></button>
    ${listOpen ? `<div class="pick-list">${list.map((o) => `<button data-pick="${o.id}" class="${o.id === op.id ? "on" : ""}">${opLine(o, o === sure)}</button>`).join("")}</div>` : ""}
    <label class="use-all"><input type="checkbox" id="use-all" ${useAll ? "checked" : ""}> استخدم كل الطاقة</label>
    <button class="big rob-go" data-rob="${op.id}" ${times ? "" : "disabled"}>${!times ? "الطاقة مش كفاية" : useAll && times > 1 ? `اسرق ×${times}` : "اسرق"}</button>`
    : '<p class="dim">مفيش سرقات بالفلتر ده دلوقتي.</p>';
  return page(art, "venetian-mask", "30 سرقة في بلد المعلّمين", "اختار السرقة", `طاقتك <b class="num">${state.energy}/${state.max_energy}</b> · قوة سرقتك <b class="num">${state.skill_arm + state.skill_brain}</b>`,
    `<div class="g-tabs">${FILTERS.map(([k, v]) => `<button data-filter="${k}" class="${filter === k ? "on" : ""}">${v}</button>`).join("")}</div>
     ${resultCard()}
     <div class="d-panel">${picker}</div>
     <div class="d-panel"><h4>أحياء البلد <small>كل حي ليه سرقاته</small></h4>
       <div class="dists">${Object.entries(DISTRICTS).map(([k, v]) => `<button class="dist${filter === k ? " on" : ""}" data-filter="${k}" style="--c:${DISTRICT_COLOR[k]}"><img src="art/district-${k}.jpg" alt=""><b>${v}</b><small>${RISK[k]} · ${ops.filter((o) => o.district === k).length} سرقات</small></button>`).join("")}</div></div>`);
}

const makesSleepy = (m) => state.fullness + m.fill >= 100;
function sleepHint(venue) {
  const items = menu.filter((m) => m.venue === venue), heavy = items.filter(makesSleepy).length;
  if (!heavy) return "";
  const what = heavy === items.length ? "أي طلب دلوقتي هينيّمك" : "في طلبات هتنيّمك";
  return `<div class="hint">الشبع عالي (${state.fullness}/100): ${what} 5 دقايق.</div>`;
}

// a small yes/no box, so nobody falls asleep by a stray tap
function confirmSleep(name) {
  return new Promise((done) => {
    const box = document.createElement("div");
    box.className = "ask";
    box.setAttribute("role", "alertdialog");
    box.setAttribute("aria-label", "تأكيد الطلب");
    box.innerHTML = `<div class="ask-card"><b>${esc(name)}</b><p>الطلب ده هيكمّل الشبع: هتنام 5 دقايق، ومفيش سرقة ولا طلبات لحد الصحيان.</p>
      <button class="big" data-yes>اطلب ونام</button><button class="big alt" data-no>لأ، بعدين</button></div>`;
    const close = (answer) => { box.remove(); done(answer); };
    box.onclick = (e) => { if (e.target === box || e.target.closest("[data-no]")) close(false); else if (e.target.closest("[data-yes]")) close(true); };
    box.onkeydown = (e) => { if (e.key === "Escape") close(false); };
    document.body.append(box);
    box.querySelector("[data-no]").focus();
  });
}

async function orderItem(id) {
  const m = menu.find((x) => x.id === id);
  if (busy || !m) return;
  if (makesSleepy(m) && !(await confirmSleep(m.name))) return;
  await act(async () => { state = await api.order(id); sfx("join"); toast("بالهنا والشفا"); });
}

function menuScreen(venue) {
  const cafe = venue === "cafe", full = state.energy >= state.max_energy;
  const why = full ? "طاقتك مليانة دلوقتي." : cafe && state.coupons < 1 ? "خلصت كوبوناتك. بييجي 10 كل ساعة، أو روح المطعم." : "";
  return page(cafe ? "scene-cafe" : "scene-elders", cafe ? "coffee" : "soup", cafe ? "الحارة القديمة" : "عربية وقعدة",
    cafe ? "القهوة" : "المطعم", cafe ? "كل طلب بكوبون" : "بالفلوس بس، وبيشبّع أكتر",
    `<p class="dim">لو الشبع وصل 100 هتنام 5 دقايق.</p>
     ${why ? `<div class="hint">${why}</div>` : sleepHint(venue)}
     <div class="list">${menu.filter((m) => m.venue === venue).map((m) => {
       const off = full || state.cash < m.price || (cafe && state.coupons < 1), warn = state.fullness + m.fill >= 100;
       return `<button class="op" data-order="${m.id}" ${off ? "disabled" : ""}><div><b>${esc(m.name)} <em>${esc(m.note)}</em></b><small>+${m.energy} طاقة · شبع +${m.fill} · ${fmt(m.price)}$${warn ? ' · <span class="sleepy">هتنام بعدها</span>' : ""}</small></div><span class="go">اطلب</span></button>`;
     }).join("")}</div>`);
}

function rankRow(r, i) {
  return `<div class="rank-row${r.name === me.name ? " me" : ""}"><b class="rk num">${["🥇", "🥈", "🥉"][i] || i + 1}</b><img class="avatar small" src="${face(r.class, r.female)}" alt=""><div class="who"><b>${flag(r.country)} ${nameTag(r.name, r.name_effect)}</b><small>${esc(r.class)} · مستوى ${r.level}</small></div><b class="num">${fmt(r.respect)} <small>احترام</small></b></div>`;
}

function rankScreen() {
  return page("scene-elders", "trophy", `الجولة الأولى · يوم ${roundDay()} من 21`, "الترتيب", "مين الكبير في البلد النهارده",
    `<div class="list one">${ranks.map(rankRow).join("") || '<p class="dim">لسه مفيش لاعيبة.</p>'}</div><button class="mini" data-go="rank">حدّث الترتيب</button>`);
}

// pick how your name looks to everyone. Free while testing, a store item later
function effectPicker() {
  const choice = (key, label) => `<button class="fx-choice${(me.name_effect || "") === key ? " on" : ""}" data-effect="${key}" aria-pressed="${(me.name_effect || "") === key}">${nameTag(me.name, key)}<small>${label}</small></button>`;
  return `<div class="d-panel"><h4>تأثير اسمك <small>ببلاش في فترة التجربة، ومبيزوّدش قوة</small></h4>
    <div class="fx-grid">${choice("", "من غير")}${Object.entries(EFFECTS).map(([k, v]) => choice(k, v)).join("")}</div></div>`;
}

// everyone in the round: online players first, then by respect
function playersScreen() {
  const list = [...ranks].sort((a, b) => b.online - a.online || b.respect - a.respect);
  const online = list.filter((r) => r.online).length;
  return `<section class="players"><div class="g-head"><div class="q-sign">${icon("users")}</div><div><span class="title">الجولة الأولى</span><h2>اللاعيبة</h2><div class="sub"><i class="dot on"></i> متصلين دلوقتي: <b class="num">${online}</b> من <b class="num">${list.length}</b></div></div></div>
    ${effectPicker()}
    <div class="p-grid">${list.map((r) => `<div class="p-card${r.name === me.name ? " me" : ""}">
      <span class="p-face"><img class="avatar" src="${face(r.class, r.female)}" alt=""><i class="dot${r.online ? " on" : ""}" title="${r.online ? "متصل" : "مش متصل"}"></i></span>
      <span class="p-info"><b>${flag(r.country)} ${nameTag(r.name, r.name_effect)}</b><small>${esc(r.class)} - ${r.level}</small><small>الاحترام: <span class="num">${fmt(r.respect)}</span></small></span></div>`).join("")}</div>
    <button class="mini" data-go="players">حدّث</button></section>`;
}

function render() {
  if (!me) root.innerHTML = authScreen();
  else if (me.isNew) root.innerHTML = createScreen();
  else if (!me.country) root.innerHTML = completeScreen();
  else {
    const asleep = left(state.asleep_until);
    const views = { home: homeScreen, rank: rankScreen, players: playersScreen,rob: robScreen, cafe: () => menuScreen("cafe"), food: () => menuScreen("food") };
    let body;
    if (roundOver() && !["home", "rank", "players"].includes(screen)) body = page("scene-city", "flag", "الجولة خلصت", "استراحة", "الجولة الجاية قريب", '<p class="dim">الترتيب لسه مفتوح.</p>');
    else if (left(state.jail_until) && ["rob", "cafe", "food"].includes(screen)) body = jailScreen();
    else body = views[screen]();
    root.innerHTML = miniBar() + topBar() + hud() + tiles()
      + (asleep ? `<div class="sleep">نوم من كتر الأكل. باقي على الصحيان <b class="num" data-until="${state.asleep_until}">${clock(asleep)}</b></div>` : "")
      + `<main class="screen">${body}</main>` + dock();
    root.querySelector(".ptile.on")?.scrollIntoView({ block: "nearest", inline: "center" });
  }
  drawIcons();
  wire();
  watchHud();
}

function wire() {
  const on = (selector, fn) => root.querySelectorAll(selector).forEach((el) => (el.onclick = () => fn(el.dataset)));
  on("[data-google]", () => act(() => api.google()));
  on("[data-out]", () => act(async () => { await api.signOut(); me = null; last = null; screen = "home"; }));
  on("[data-sound]", () => { toggleSound(); sfx("join"); render(); });
  on("[data-cls]", (d) => { picked.cls = d.cls; render(); });
  on("[data-sex]", (d) => { picked.female = d.sex === "f"; render(); });
  on("[data-go]", (d) => (d.quick ? rob(Number(d.quick)) : go(d.go)));
  on("[data-soon]", (d) => toast(d.soon + ": لسه بنبنيه، قريب."));
  on("[data-filter]", (d) => { filter = d.filter; listOpen = false; last = null; render(); });
  on("[data-open]", () => { listOpen = !listOpen; render(); root.querySelector(".pick-list .on")?.scrollIntoView({ block: "nearest" }); });
  on("[data-pick]", (d) => { chosen = Number(d.pick); listOpen = false; last = null; remember(); render(); });
  const all = document.getElementById("use-all");
  if (all) all.onchange = () => { useAll = all.checked; remember(); render(); };
  on("[data-effect]", (d) => act(async () => {
    const effect = d.effect || null;
    await api.setNameEffect(effect);
    me.name_effect = effect;
    ranks = await api.leaderboard();
    sfx("join");
  }));
  on("[data-rob]", (d) => rob(Number(d.rob), useAll));
  on("[data-order]", (d) => orderItem(Number(d.order)));
  on("[data-bail]", () => act(async () => { state = await api.bail(); last = null; sfx("cash"); toast("خرجت من الحجز"); }));

  const mail = document.getElementById("mail");
  if (mail) mail.onsubmit = (e) => {
    e.preventDefault();
    const email = document.getElementById("email").value.trim();
    act(async () => { await api.emailLink(email); toast("بعتنا اللينك. افتحه من نفس الجهاز."); });
  };
  const age = document.getElementById("age"), country = document.getElementById("country");
  if (age) age.oninput = () => (picked.age = age.value);
  if (country) country.onchange = () => (picked.country = country.value);

  const form = document.getElementById("new");
  if (form) {
    const input = document.getElementById("name");
    input.oninput = () => (picked.name = input.value);
    form.onsubmit = (e) => {
      e.preventDefault();
      act(async () => { await api.createPlayer(picked.name.trim(), picked.cls, picked.female, Number(picked.age), picked.country); sfx("intro"); await boot(); });
    };
  }
  const details = document.getElementById("details");
  if (details) details.onsubmit = (e) => {
    e.preventDefault();
    act(async () => { await api.setDetails(Number(picked.age), picked.country); await boot(); });
  };
}

// count down every second; ask the server again when a timer ends and once a minute
let ticks = 0;
setInterval(async () => {
  let ended = false;
  root.querySelectorAll("[data-until]").forEach((el) => {
    const s = left(el.dataset.until);
    el.textContent = clock(s);
    if (!s) ended = true;
  });
  ticks++;
  if (me && !me.isNew && !busy && (ended || ticks % 60 === 0) && !document.hidden) {
    const keep = scrollY;
    state = await api.state().catch(() => state);
    render();
    scrollTo(0, keep);
  }
}, 1000);

// the observer only fires at its edges; this keeps the bar right during fast jumps too
addEventListener("scroll", () => {
  const hud = root.querySelector(".d-bars");
  if (hud) root.querySelector(".m-bar")?.classList.toggle("show", hud.getBoundingClientRect().bottom < 8);
}, { passive: true });

api.onAuth(boot);
boot();
