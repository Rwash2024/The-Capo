// The Capo, phase 1. The screens only show what the server says; nothing here changes money or energy.
// window.CAPO_API lets a local test swap in a fake server.
import { esc, fmt, left, clock, face, icon, drawIcons, sfx, soundEnabled, toggleSound, toast, suspense, fireworks } from "./ui.js";

const api = window.CAPO_API || (await import("./api.js")).api;
const root = document.getElementById("app");

const CLASSES = ["الحرامي", "البلطجي", "التاجر", "المخلّص"];
const DISTRICTS = { hara: "الحارة القديمة", port: "الميناء", towers: "الأبراج", black: "السوق السودا", desert: "أطراف الصحرا" };
// [screen or "" while not built yet, picture, focus, label]
const TILES = [
  ["home", "district-hara", "50% 60%", "الرئيسية"], ["rob", "district-desert", "50% 40%", "السرقة"], ["cafe", "scene-cafe", "50% 60%", "القهوة"],
  ["food", "scene-elders", "20% 60%", "المطعم"], ["rank", "district-towers", "50% 45%", "الترتيب"],
  ["", "scene-gym", "50% 40%", "التدريب"], ["", "scene-clinic", "50% 45%", "العيادة"], ["", "scene-arena", "50% 55%", "الحلبة"],
  ["", "scene-workshop", "65% 60%", "الورشة"], ["", "scene-projects", "50% 60%", "المشاريع"], ["", "scene-bank", "55% 70%", "البنك"],
  ["", "district-black", "50% 55%", "العالم السفلي"], ["", "scene-city", "45% 45%", "المدينة"], ["", "scene-gang", "50% 55%", "الشلّة"],
];

let me = null, state = null, round = null, ops = [], menu = [], ranks = [];
let screen = "home", district = "hara", last = null, busy = false;
const picked = { cls: "الحرامي", female: false, name: "" };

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
  if (to === "rank" || to === "home") act(async () => { ranks = await api.leaderboard(); }).then(showScreen);
  else { render(); showScreen(); }
}
// on a phone the numbers fill the first screenful, so jump to the place that was opened
function showScreen() {
  if (innerWidth < 900 && screen !== "home") document.querySelector(".ptiles")?.scrollIntoView({ block: "start" });
}

async function rob(id) {
  const o = ops.find((x) => x.id === id);
  if (busy || !o) return;
  await act(async () => {
    last = await suspense(o.name, chanceOf(o), () => api.rob(id));
    last.op = o.name;
    state = last.state;
    screen = "rob";
    district = o.district;
    if (last.success) {
      sfx("cash");
      if (last.reward >= 2000) fireworks();
      toast("نجحت: +" + fmt(last.reward) + "$");
    } else {
      sfx(last.jail_minutes ? "jail-door" : "hit");
      toast("العملية فشلت", false);
    }
  });
  document.querySelector(".res")?.scrollIntoView({ block: "center" });
}

/* ---------- sign in and first visit ---------- */
function authScreen() {
  return `<div class="au"><div class="au-box">
    <img class="logo" src="art/logo-square.jpg" alt="ذا كابو">
    <h1>ذا كابو</h1><p class="dim">بلد المعلّمين مستنياك</p>
    <button class="big" data-google>الدخول بحساب جوجل</button>
    <p class="dim">أو لينك على الإيميل، من غير باسورد</p>
    <form id="mail"><input id="email" type="email" required placeholder="name@example.com" dir="ltr" aria-label="الإيميل" autocomplete="email">
      <button class="big alt" type="submit">ابعت اللينك</button></form>
  </div></div>`;
}

function createScreen() {
  return `<div class="au"><div class="au-box">
    <h2>اسمك في البلد</h2>
    <img class="logo" src="${face(picked.cls, picked.female)}" alt="">
    <div class="g-tabs center">${CLASSES.map((c) => `<button data-cls="${c}" class="${picked.cls === c ? "on" : ""}">${c}</button>`).join("")}</div>
    <div class="g-tabs center"><button data-sex="m" class="${picked.female ? "" : "on"}">صورة راجل</button><button data-sex="f" class="${picked.female ? "on" : ""}">صورة ست</button></div>
    <form id="new"><input id="name" minlength="3" maxlength="16" required placeholder="مثلًا: ابن الحارة" value="${esc(picked.name)}" aria-label="الاسم">
      <button class="big" type="submit">ادخل البلد</button></form>
    <button class="mini" data-out>خروج</button>
  </div></div>`;
}

/* ---------- the frame around every screen ---------- */
function topBar() {
  const menuItem = (k, label) => `<button data-go="${k}" class="${screen === k ? "on" : ""}">${label}</button>`;
  return `<nav class="d-nav">
    <button class="d-logo" data-go="home"><img src="art/logo-square.jpg" alt="">ذا كابو</button>
    <div class="d-menu">${menuItem("home", "الرئيسية")}${menuItem("rob", "السرقة")}${menuItem("cafe", "القهوة")}${menuItem("food", "المطعم")}${menuItem("rank", "الترتيب")}</div>
    <span class="d-round">الجولة الأولى · <b class="num">يوم ${roundDay()} من 21</b></span>
    <button class="round-btn" data-sound aria-label="${soundEnabled() ? "اقفل الصوت" : "شغّل الصوت"}">${icon(soundEnabled() ? "volume-2" : "volume-x")}</button>
    <button class="round-btn" data-out aria-label="خروج">${icon("log-out")}</button>
  </nav>`;
}

function hud() {
  const bar = (label, value, max, color) => `<div><span>${label}</span><div class="bar"><i style="width:${(value / max) * 100}%;--c:${color}"></i></div><b class="num">${value}/${max}</b></div>`;
  const stat = (label, value) => `<div><dt>${label}</dt><dd class="num">${value}</dd></div>`;
  return `<header class="d-hud">
    <div class="d-me"><img class="avatar" src="${face(me.class, me.female)}" alt=""><span><b>${esc(me.name)}</b><small>مستوى ${state.level} · ${me.class}</small></span></div>
    <div class="d-bars">${bar("الطاقة", state.energy, state.max_energy, "var(--lamp)")}${bar("الشبع", state.fullness, 100, "var(--green)")}${bar("الصحة", state.health, 100, "var(--blue)")}</div>
    <dl class="d-stats">${stat("الفلوس", fmt(state.cash) + "$")}${stat("الاحترام", fmt(state.respect))}${stat("دراع", state.skill_arm)}${stat("عقل", state.skill_brain)}${stat("كاريزما", state.skill_charisma)}${stat("الكوبونات", state.coupons + "/" + state.max_coupons)}</dl>
  </header>`;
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
    `<div class="d-panel center-box lose"><small>فاضل على خروجك</small><span class="timer num" data-until="${state.jail_until}">${clock(left(state.jail_until))}</span></div>
     <button class="big" data-bail ${state.cash < bailCost() ? "disabled" : ""}>ادفع الكفالة · ${fmt(bailCost())}$</button>
     <p class="dim">السعر بيقل كل ما الوقت يعدي.</p>`);
}

function resultCard() {
  if (!last) return "";
  const c = last.success ? "var(--green)" : "var(--blood)";
  const gains = last.success
    ? `<div class="gains"><span>الفلوس <b class="num" dir="ltr">+${fmt(last.reward)}$</b></span><span>${last.skill === "arm" ? "دراع" : "عقل"} <b dir="ltr">+1</b></span></div>`
    : `<div class="gains"><span>${last.jail_minutes ? `اتحجزت <b class="num">${last.jail_minutes}</b> دقيقة` : "انت جديد: من غير حجز"}</span></div>`;
  return `<div class="res ${last.success ? "" : "shake"}" style="--c:${c}"><span class="line">${last.success ? "العملية نجحت" : "العملية فشلت"} · ${esc(last.op)}</span>${gains}</div>`;
}

function robScreen() {
  return page("district-" + district, "venetian-mask", "السرقة", DISTRICTS[district], "الأخضر سهل، والأحمر خطر",
    `<div class="g-tabs">${Object.entries(DISTRICTS).map(([k, v]) => `<button data-district="${k}" class="${district === k ? "on" : ""}">${v}</button>`).join("")}</div>
     ${resultCard()}
     <div class="list">${ops.filter((o) => o.district === district).map((o) => {
       const c = chanceOf(o), short = state.energy < o.energy;
       return `<button class="op" data-rob="${o.id}" ${short ? "disabled" : ""}><div><b>${esc(o.name)}</b><small>طاقة ${o.energy} · <span class="pct" style="--c:${chanceColor(c)}">فرصتك ${c}%</span> · حوالي ${fmt(o.power * o.energy * 3)}$</small></div><span class="go">${short ? "الطاقة قليلة" : "اسرق"}</span></button>`;
     }).join("")}</div>`);
}

function menuScreen(venue) {
  const cafe = venue === "cafe", full = state.energy >= state.max_energy;
  const why = full ? "طاقتك مليانة دلوقتي." : cafe && state.coupons < 1 ? "خلصت كوبوناتك. كوبون جديد كل ساعة، أو روح المطعم." : "";
  return page(cafe ? "scene-cafe" : "scene-elders", cafe ? "coffee" : "soup", cafe ? "الحارة القديمة" : "عربية وقعدة",
    cafe ? "القهوة" : "المطعم", cafe ? "كل طلب بكوبون" : "بالفلوس بس، وبيشبّع أكتر",
    `<p class="dim">لو الشبع وصل 100 هتنام 5 دقايق.</p>
     ${why ? `<div class="hint">${why}</div>` : ""}
     <div class="list">${menu.filter((m) => m.venue === venue).map((m) => {
       const off = full || state.cash < m.price || (cafe && state.coupons < 1), warn = state.fullness + m.fill >= 100;
       return `<button class="op${warn ? " warn" : ""}" data-order="${m.id}" ${off ? "disabled" : ""}><div><b>${esc(m.name)} <em>${esc(m.note)}</em></b><small>+${m.energy} طاقة · شبع +${m.fill} · ${fmt(m.price)}$</small></div><span class="go">${warn ? "هتنام!" : "اطلب"}</span></button>`;
     }).join("")}</div>`);
}

function rankRow(r, i) {
  return `<div class="rank-row${r.name === me.name ? " me" : ""}"><b class="rk num">${["🥇", "🥈", "🥉"][i] || i + 1}</b><img class="avatar small" src="${face(r.class, r.female)}" alt=""><div class="who"><b>${esc(r.name)}</b><small>مستوى ${r.level}</small></div><b class="num">${fmt(r.respect)} <small>احترام</small></b></div>`;
}

function rankScreen() {
  return page("scene-elders", "trophy", `الجولة الأولى · يوم ${roundDay()} من 21`, "الترتيب", "مين الكبير في البلد النهارده",
    `<div class="list one">${ranks.map(rankRow).join("") || '<p class="dim">لسه مفيش لاعيبة.</p>'}</div><button class="mini" data-go="rank">حدّث الترتيب</button>`);
}

function render() {
  if (!me) root.innerHTML = authScreen();
  else if (me.isNew) root.innerHTML = createScreen();
  else {
    const asleep = left(state.asleep_until);
    const views = { home: homeScreen, rank: rankScreen, rob: robScreen, cafe: () => menuScreen("cafe"), food: () => menuScreen("food") };
    let body;
    if (roundOver() && !["home", "rank"].includes(screen)) body = page("scene-city", "flag", "الجولة خلصت", "استراحة", "الجولة الجاية قريب", '<p class="dim">الترتيب لسه مفتوح.</p>');
    else if (left(state.jail_until) && ["rob", "cafe", "food"].includes(screen)) body = jailScreen();
    else body = views[screen]();
    root.innerHTML = topBar() + hud() + tiles()
      + (asleep ? `<div class="sleep">نوم من كتر الأكل. باقي على الصحيان <b class="num" data-until="${state.asleep_until}">${clock(asleep)}</b></div>` : "")
      + `<main class="screen">${body}</main>` + dock();
    root.querySelector(".ptile.on")?.scrollIntoView({ block: "nearest", inline: "center" });
  }
  drawIcons();
  wire();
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
  on("[data-district]", (d) => { district = d.district; last = null; render(); });
  on("[data-rob]", (d) => rob(Number(d.rob)));
  on("[data-order]", (d) => act(async () => { state = await api.order(Number(d.order)); sfx("join"); toast("بالهنا والشفا"); }));
  on("[data-bail]", () => act(async () => { state = await api.bail(); last = null; sfx("cash"); toast("خرجت من الحجز"); }));

  const mail = document.getElementById("mail");
  if (mail) mail.onsubmit = (e) => {
    e.preventDefault();
    const email = document.getElementById("email").value.trim();
    act(async () => { await api.emailLink(email); toast("بعتنا اللينك. افتحه من نفس الجهاز."); });
  };
  const form = document.getElementById("new");
  if (form) {
    const input = document.getElementById("name");
    input.oninput = () => (picked.name = input.value);
    form.onsubmit = (e) => {
      e.preventDefault();
      act(async () => { await api.createPlayer(picked.name.trim(), picked.cls, picked.female); sfx("intro"); await boot(); });
    };
  }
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

api.onAuth(boot);
boot();
