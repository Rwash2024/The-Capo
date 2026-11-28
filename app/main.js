// The Capo, phase 1: sign in, name, robberies, café and restaurant, jail, ranking.
// The screens only show what the server says; nothing here changes money or energy.
// window.CAPO_API lets a local test swap in a fake server.
const api = window.CAPO_API || (await import("./api.js")).api;

const root = document.getElementById("app");
const CLASSES = [["الحرامي", "thief"], ["البلطجي", "bully"], ["التاجر", "merchant"], ["المخلّص", "fixer"]];
const DISTRICTS = { hara: "الحارة القديمة", port: "الميناء", towers: "الأبراج", black: "السوق السودا", desert: "أطراف الصحرا" };
const TABS = [["rob", "السرقة"], ["cafe", "القهوة"], ["food", "المطعم"], ["rank", "الترتيب"]];

let me = null, state = null, round = null, ops = [], menu = [], ranks = [];
let tab = "rob", district = "hara", last = null, busy = false;
const picked = { cls: "الحرامي", female: false, name: "" };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (n) => Number(n).toLocaleString("en-US");
const face = (cls, female) => `art/avatar-${CLASSES.find((c) => c[0] === cls)?.[1] || "thief"}-${female ? "f" : "m"}.jpg`;
const left = (iso) => Math.max(0, Math.ceil((new Date(iso || 0) - Date.now()) / 1000));
const clock = (s) => String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
// same formulas as the server, used only to label buttons
const chanceOf = (o) => Math.max(5, Math.min(100, Math.round(((state.skill_arm + state.skill_brain) / o.power) * 100)));
const bailCost = () => Math.max(100, Math.ceil(left(state.jail_until) / 60) * 150);

let toastTimer;
function toast(text, good = true) {
  const t = document.getElementById("toast");
  t.textContent = text;
  t.className = "show" + (good ? "" : " bad");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ""), 3000);
}

// one action at a time, errors shown in plain words
async function act(fn) {
  if (busy) return;
  busy = true;
  root.querySelectorAll("button").forEach((b) => (b.disabled = true));
  try { await fn(); }
  catch (e) {
    toast(e.message, false);
    if (me) state = await api.state().catch(() => state);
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
      [state, ops, menu] = await Promise.all([api.state(), api.operations(), api.menu()]);
      round = (await api.rounds())[0];
    }
    render();
  } catch (e) {
    root.innerHTML = `<div class="auth"><p>${esc(e.message)}</p><button class="main" id="again">جرّب تاني</button></div>`;
    document.getElementById("again").onclick = boot;
  }
}

function authScreen() {
  return `<div class="auth">
    <img class="logo" src="art/logo-square.jpg" alt="ذا كابو">
    <h1>أهلًا في بلد المعلّمين</h1>
    <button class="main" data-google>الدخول بحساب جوجل</button>
    <p class="dim">أو لينك على الإيميل، من غير باسورد</p>
    <form id="mail"><input id="email" type="email" required placeholder="name@example.com" dir="ltr" aria-label="الإيميل" autocomplete="email">
      <p></p><button type="submit">ابعت اللينك</button></form>
  </div>`;
}

function createScreen() {
  return `<div class="auth">
    <h2>اسمك في البلد</h2>
    <img class="logo" src="${face(picked.cls, picked.female)}" alt="">
    <div class="chips" style="justify-content:center">${CLASSES.map(([c]) => `<button data-cls="${c}" class="${picked.cls === c ? "on" : ""}">${c}</button>`).join("")}</div>
    <div class="chips" style="justify-content:center"><button data-sex="m" class="${picked.female ? "" : "on"}">صورة راجل</button><button data-sex="f" class="${picked.female ? "on" : ""}">صورة ست</button></div>
    <form id="new"><input id="name" minlength="3" maxlength="16" required placeholder="مثلًا: ابن الحارة" value="${esc(picked.name)}" aria-label="الاسم">
      <p></p><button class="main" type="submit">ادخل البلد</button></form>
    <button data-out>خروج</button>
  </div>`;
}

function header() {
  const day = round ? Math.min(21, Math.floor((Date.now() - new Date(round.starts_at)) / 864e5) + 1) : 1;
  const stat = (label, value) => `<div class="stat"><span>${label}</span><b class="num">${value}</b></div>`;
  const bar = (value, max, color) => `<div class="bar"><i style="width:${(value / max) * 100}%;background:${color}"></i></div>`;
  return `<header class="head"><img class="face" src="${face(me.class, me.female)}" alt="">
      <div><b>${esc(me.name)}</b><p class="dim">مستوى ${state.level} · ${me.class} · يوم ${day} من 21</p></div>
      <button data-out>خروج</button></header>
    <div class="stats">${stat("الفلوس", fmt(state.cash) + "$")}${stat("الاحترام", fmt(state.respect))}${stat("دراع", state.skill_arm)}${stat("عقل", state.skill_brain)}${stat("الكوبونات", state.coupons + "/" + state.max_coupons)}</div>
    <div class="panel"><div class="row"><span>الطاقة</span><b class="num">${state.energy}/${state.max_energy}</b></div>${bar(state.energy, state.max_energy, "var(--lamp)")}
      <div class="row"><span>الشبع</span><b class="num">${state.fullness}/100</b></div>${bar(state.fullness, 100, "var(--green)")}</div>`;
}

const page = (art, content) => `<section class="page"><img class="art" src="art/${art}.jpg" alt=""><div class="content">${content}</div></section>`;

function jailScreen() {
  return page("scene-jail", `<h2>انت في الحجز</h2>
    <div class="panel result lose"><span>فاضل على الخروج</span><span class="big num" data-until="${state.jail_until}">${clock(left(state.jail_until))}</span></div>
    <button class="main" data-bail ${state.cash < bailCost() ? "disabled" : ""}>ادفع الكفالة · ${fmt(bailCost())}$</button>
    <p class="dim">السعر بيقل كل ما الوقت يعدي.</p>`);
}

function robScreen() {
  const result = last
    ? `<div class="panel result ${last.success ? "" : "lose"}">${last.success
        ? `<span class="big num" dir="ltr">+${fmt(last.reward)}$</span><span>العملية نجحت · +1 ${last.skill === "arm" ? "دراع" : "عقل"}</span>`
        : `<b>العملية فشلت</b><span>${last.jail_minutes ? "اتحجزت " + last.jail_minutes + " دقيقة" : "محمي علشان انت جديد: من غير حجز"}</span>`}</div>`
    : "";
  return page("district-" + district, `<h2>السرقة</h2>
    <div class="chips">${Object.entries(DISTRICTS).map(([k, v]) => `<button data-district="${k}" class="${district === k ? "on" : ""}">${v}</button>`).join("")}</div>
    ${result}
    <div class="list">${ops.filter((o) => o.district === district).map((o) => {
      const c = chanceOf(o);
      return `<div class="item"><div><b>${esc(o.name)}</b><small>طاقة ${o.energy} · <span style="color:${c >= 70 ? "var(--green)" : c >= 40 ? "var(--lamp)" : "var(--blood)"}">فرصتك ${c}%</span> · حوالي ${fmt(o.power * o.energy * 3)}$</small></div>
        <button class="main" data-rob="${o.id}" ${state.energy < o.energy ? "disabled" : ""}>اسرق</button></div>`;
    }).join("")}</div>`);
}

function menuScreen(venue) {
  const cafe = venue === "cafe", full = state.energy >= state.max_energy;
  return page(cafe ? "scene-cafe" : "scene-elders", `<h2>${cafe ? "القهوة" : "المطعم"}</h2>
    <p class="dim">${cafe ? "كل طلب بكوبون، والكوبون الجديد كل ساعة." : "بالفلوس بس، وبيشبّع أكتر."} لو الشبع وصل 100 هتنام 30 دقيقة.</p>
    ${full ? '<p class="dim">طاقتك مليانة دلوقتي.</p>' : ""}
    <div class="list">${menu.filter((m) => m.venue === venue).map((m) => {
      const off = full || state.cash < m.price || (cafe && state.coupons < 1);
      return `<div class="item"><div><b>${esc(m.name)}</b><small>+${m.energy} طاقة · شبع +${m.fill} · ${fmt(m.price)}$</small></div>
        <button data-order="${m.id}" ${off ? "disabled" : ""}>${state.fullness + m.fill >= 100 ? "هتنام!" : "اطلب"}</button></div>`;
    }).join("")}</div>`);
}

function rankScreen() {
  return page("scene-elders", `<h2>الترتيب</h2>
    <div class="list">${ranks.map((r, i) => `<div class="item" ${r.name === me.name ? 'style="border-color:var(--brass)"' : ""}><div class="row" style="justify-content:flex-start"><b class="num">${i + 1}</b><img class="face" src="${face(r.class, r.female)}" alt=""><div><b>${esc(r.name)}</b><small>مستوى ${r.level}</small></div></div><b class="num">${fmt(r.respect)} <small>احترام</small></b></div>`).join("") || '<p class="dim">لسه مفيش لاعبين.</p>'}</div>
    <button data-refresh>حدّث الترتيب</button>`);
}

function render() {
  if (!me) root.innerHTML = authScreen();
  else if (me.isNew) root.innerHTML = createScreen();
  else {
    const over = round && Date.now() >= new Date(round.ends_at);
    const asleep = left(state.asleep_until);
    let body;
    if (tab === "rank") body = rankScreen();
    else if (over) body = page("scene-city", "<h2>الجولة خلصت</h2><p>استريّح شوية، والجولة الجاية قريب. الترتيب لسه مفتوح.</p>");
    else if (left(state.jail_until)) body = jailScreen();
    else body = tab === "rob" ? robScreen() : menuScreen(tab);
    root.innerHTML = header()
      + (asleep ? `<div class="panel result lose">😴 نوم من كتر الأكل. باقي على الصحيان <b class="num" data-until="${state.asleep_until}">${clock(asleep)}</b></div>` : "")
      + body
      + `<nav class="nav">${TABS.map(([k, v]) => `<button data-tab="${k}" class="${tab === k ? "on" : ""}">${v}</button>`).join("")}</nav>`;
  }
  wire();
}

function wire() {
  const on = (selector, fn) => root.querySelectorAll(selector).forEach((el) => (el.onclick = () => fn(el.dataset)));
  on("[data-google]", () => act(() => api.google()));
  on("[data-out]", () => act(async () => { await api.signOut(); me = null; last = null; }));
  on("[data-cls]", (d) => { picked.cls = d.cls; render(); });
  on("[data-sex]", (d) => { picked.female = d.sex === "f"; render(); });
  on("[data-tab]", (d) => {
    tab = d.tab; last = null;
    if (tab === "rank") act(async () => { ranks = await api.leaderboard(); });
    else render();
    scrollTo(0, 0);
  });
  on("[data-district]", (d) => { district = d.district; last = null; render(); });
  on("[data-rob]", (d) => act(async () => {
    last = await api.rob(Number(d.rob));
    state = last.state;
    // on a phone the result card can be off screen, so say it up top too
    toast(last.success ? "نجحت: +" + fmt(last.reward) + "$" : "العملية فشلت", last.success);
  }));
  on("[data-order]", (d) => act(async () => { state = await api.order(Number(d.order)); toast("بالهنا والشفا"); }));
  on("[data-bail]", () => act(async () => { state = await api.bail(); last = null; toast("خرجت من الحجز"); }));
  on("[data-refresh]", () => act(async () => { ranks = await api.leaderboard(); }));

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
      act(async () => { await api.createPlayer(picked.name.trim(), picked.cls, picked.female); await boot(); });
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
    state = await api.state().catch(() => state);
    render();
  }
}, 1000);

api.onAuth(boot);
boot();
