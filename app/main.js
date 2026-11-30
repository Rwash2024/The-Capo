// The Capo, phase 1. The screens only show what the server says; nothing here changes money or energy.
// window.CAPO_API lets a local test swap in a fake server.
import { esc, fmt, left, clock, face, icon, drawIcons, sfx, soundEnabled, toggleSound, toast, failed, suspense, fireworks, COUNTRIES, flag, EFFECTS, nameTag, placeOf, FACES, intro } from "./ui.js";

import { createPlaces } from "./places.js";
import { createGang } from "./gang.js";
import { createStreet } from "./street.js";
import { createWorks } from "./works.js";
import { createFights } from "./fights.js";
import { createProfile } from "./profile.js";
import { createSettings } from "./settings.js";
import { createScammers } from "./ranks.js";
import { shrinkPhoto } from "./photo.js";
import { createMod } from "./mod.js";

const api = window.CAPO_API || (await import("./api.js")).api;
const root = document.getElementById("app");

const CLASSES = ["الحرامي", "البلطجي", "التاجر", "المخلّص"];
const DISTRICTS = { hara: "الحارة القديمة", port: "الميناء", towers: "الأبراج", black: "السوق السودا", desert: "أطراف الصحرا" };
// [screen or "" while not built yet, picture, focus, label]
const TILES = [
  ["home", "district-hara", "50% 60%", "الرئيسية"], ["profile", "", "50% 30%", "ملفي"], ["rob", "district-desert", "50% 40%", "السرقة"], ["cafe", "scene-cafe", "50% 60%", "القهوة"],
  ["food", "scene-elders", "20% 60%", "المطعم"], ["hara", "scene-mentor", "50% 45%", "المهمات"], ["path", "scene-city", "50% 35%", "المسيرة"], ["under", "district-black", "50% 40%", "العالم السفلي"],
  ["gang", "scene-gang", "50% 55%", "الشلّة"], ["projects", "scene-projects", "50% 60%", "المشاريع"], ["gym", "scene-gym", "50% 40%", "التدريب"],
  ["", "scene-arena", "50% 55%", "الحلبة"], ["clinic", "scene-clinic", "50% 45%", "العيادة"], ["bank", "scene-bank", "55% 70%", "البنك"],
  ["", "scene-city", "45% 45%", "المدينة"], ["", "district-towers", "50% 30%", "الحرب"], ["rank", "district-towers", "50% 45%", "الترتيب"],
  ["players", "district-port", "50% 60%", "اللاعيبة"], ["badges", "scene-elders", "70% 50%", "إنجازاتي"], ["more", "district-black", "50% 70%", "المزيد"],
];
// screens opened from inside a place keep that place's tile lit
const INSIDE = { street: "rob", workshop: "under", store: "under", harbor: "under", workshops: "under", guide: "more", wallet: "more", mod: "more" };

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

/* ---------- the day: every game day has one event, and some have "today's catch" (a special robbery, double money) ---------- */
let allOps = [], events = [], days = [];
const today = () => days.find((d) => d.day === roundDay()) || { event: "normal", special_op: null };
const ev = () => events.find((e) => e.kind === today().event) || { kind: "normal", name: "يوم عادي", note: "", chance_mult: 1, gain_mult: 1, jail_mult: 1, price_mult: 1 };
const catchOp = () => allOps.find((o) => o.id === today().special_op);
// the special robberies show only on their day
const refreshOps = () => (ops = allOps.filter((o) => !o.special || o.id === today().special_op));
const priceOf = (m) => Math.round(m.price * ev().price_mult * perk().price_mult);
// when the current game day ends (it starts every 6 hours from the round's start)
const dayEnds = () => (round ? new Date(new Date(round.starts_at).getTime() + roundDay() * GAME_DAY).toISOString() : null);

// same formulas as the server, used only to label buttons
// each character's edge (class_perks on the server), mirrored here only to label buttons
let perks = [];
const NO_PERK = { difficulty: "", note: "", chance_mult: 1, gear_mult: 1, income_mult: 1, sell_mult: 1, bail_mult: 1, price_mult: 1 };
const perkOf = (cls) => perks.find((p) => p.class === cls) || NO_PERK;
const perk = () => perkOf(me?.class);
// robbery power = arm + brain + the weapon in use
const robPower = () => state.skill_arm + state.skill_brain + Math.round(gearPower(state.weapon_id) * perk().gear_mult);
const chanceOf = (o) => Math.max(5, Math.min(100, Math.round((robPower() / o.power) * 100 * ev().chance_mult * perk().chance_mult)));
const bailCost = () => Math.ceil(Math.max(100, Math.ceil(left(state.jail_until) / 60) * 150) * perk().bail_mult);
const chanceColor = (c) => (c >= 70 ? "var(--green)" : c >= 40 ? "var(--lamp)" : "var(--blood)");
// a game day is 6 real hours, so a 21-day round has 84 game days
const GAME_DAY = 6 * 36e5;
const roundDays = () => (round ? Math.round((new Date(round.ends_at) - new Date(round.starts_at)) / GAME_DAY) : 84);
const roundDay = () => (round ? Math.max(1, Math.min(roundDays(), Math.floor((Date.now() - new Date(round.starts_at)) / GAME_DAY) + 1)) : 1);
const roundOver = () => round && Date.now() >= new Date(round.ends_at);
// the game's clock runs four times as fast as the real one: a game day is 6 real hours and starts at
// 00:00, 06:00, 12:00 and 18:00 Cairo time (the round's start sits on one of those)
const gameSeconds = () => (round ? (Math.floor((((Date.now() - new Date(round.starts_at)) % GAME_DAY) + GAME_DAY) % GAME_DAY / 1000) * 4) : 0);
const timeNow = () => [Math.floor(gameSeconds() / 3600), Math.floor(gameSeconds() / 60) % 60, gameSeconds() % 60].map((n) => String(n).padStart(2, "0")).join(":");
// the real moment a game day starts, as players in Egypt read it
const realTime = (d) => new Date(new Date(round.starts_at).getTime() + (d - 1) * GAME_DAY).toLocaleString("en-GB", { timeZone: "Africa/Cairo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
// the next game days and when each one starts for real
const schedule = () => (round ? Array.from({ length: Math.min(8, roundDays() - roundDay()) }, (_, i) => roundDay() + 1 + i)
  .map((d) => `<div class="log-row"><span>يوم <b class="num">${d}</b></span><small class="num" dir="ltr">${realTime(d)}</small></div>`).join("") : "");
// energy: time, the cafe and the restaurant fill up to max_energy (100); only the full refill reaches tank_energy (1000)
const tank = () => state.tank_energy || 1000;
// Arabic counting: 3 to 10 take the plural ("3 مرات"), everything else the singular ("11 مرة")
const count = (n, one, few) => `${fmt(n)} ${n >= 3 && n <= 10 ? few : one}`;
const REFILL_PER_COUPON = 100; // same as the server's full_refill()
// the price of a point of energy follows the level and comes from the server
let refill = { price: 40 };
function refillPlan() {
  const fill = Math.max(0, Math.min(tank() - state.energy, state.coupons * REFILL_PER_COUPON, Math.floor(state.cash / refill.price)));
  return { fill, cost: fill * refill.price, coupons: Math.ceil(fill / REFILL_PER_COUPON) };
}
// same loop as the server's fill_up(): one item again and again, stopping before sleep
function fillPlan(m) {
  let { energy, cash, coupons, fullness } = state, times = 0;
  while (energy < state.max_energy && cash >= priceOf(m) && fullness + m.fill < 100 && (m.venue !== "cafe" || coupons >= 1)) {
    if (m.venue === "cafe") coupons--;
    cash -= priceOf(m); energy = Math.min(state.max_energy, energy + m.energy); fullness += m.fill; times++;
  }
  return { times, cost: times * priceOf(m), energy, fullness, coupons: state.coupons - coupons };
}
// levels come from the server: each needs respect and solo robberies (other needs are shown only if above zero)
let levels = [], career = { group_jobs: 0, projects: 0 };
// what a level asks for: [label, what I have, what it needs], only the ones it really asks
const needsOf = (l) => [["احترام", state.respect, l.respect], ["سرقات فردية", state.rob_wins || 0, l.wins], ["سرقات جماعية", career.group_jobs, l.group_jobs], ["وحدات مشاريع", career.projects, l.projects]].filter((x) => x[2] > 0);
const progressOf = (l) => { const all = needsOf(l); return all.length ? Math.floor((all.reduce((a, [, have, need]) => a + Math.min(1, have / need), 0) / all.length) * 100) : 100; };
const needRow = ([label, have, need]) => `<div class="lv-row"><span>${label}</span><div class="bar"><i style="width:${Math.min(100, (have / need) * 100)}%;--c:${have >= need ? "var(--green)" : "var(--lamp)"}"></i></div><b class="num">${fmt(Math.min(have, need))}/${fmt(need)}</b></div>`;
// a robbery opens with the level (respect) and, for the biggest ones, on a day of the round
const levelOk = (o) => state.level >= (o.min_level || 1);
const dayOk = (o) => roundDay() >= (o.from_day || 1);
const isOpen = (o) => levelOk(o) && dayOk(o);
const lockText = (o) => (!levelOk(o) ? `مستوى ${o.min_level}` : `يوم ${o.from_day}`);
const levelName = (n = state.level) => levels.find((l) => l.level === n)?.name || "";
const nextLevel = () => levels.find((l) => l.level === state.level + 1);
const DISTRICT_LEVEL = (k) => Math.min(...allOps.filter((o) => o.district === k && !o.special).map((o) => o.min_level || 1), levels.length || 5);
function levelPanel(compact = false) {
  const n = nextLevel();
  // the robberies the next level opens (one or two), and a district if its first robbery is among them
  const opens = n ? allOps.filter((o) => !o.special && o.min_level === n.level).map((o) => o.name) : [];
  const newDistricts = n ? Object.keys(DISTRICTS).filter((k) => DISTRICT_LEVEL(k) === n.level).map((k) => DISTRICTS[k]) : [];
  return `<div class="d-panel lv-panel"><h4>مستوى ${state.level} · ${esc(levelName())} <small>${n ? `الجاي: ${esc(n.name)}` : "آخر مستوى متاح دلوقتي"}</small></h4>
    ${n ? needsOf(n).map(needRow).join("")
      + `<p class="dim lv-opens">${opens.length ? `${icon("lock-open")} في مستوى ${n.level} بتتفتح: <b>${opens.map(esc).join(" و")}</b>${newDistricts.length ? ` (وبيتفتح ${newDistricts.join(" و")})` : ""}.` : ""}${compact ? "" : " وأقصى كوبوناتك بيزيد 20."}</p>`
      : '<p class="dim">وصلت آخر مستوى. انت الكابو.</p>'}</div>`;
}
/* ---------- the mentor's story: one part at a time, the server checks the goal and gives the reward ---------- */
let missions = [], progress = [];
const MENTOR = "المعلّم سيد";
const CHAPTERS = { 1: "أول يوم في الحارة", 2: "السوق السودا", 3: "الميناء" };
// the part to show: the first one not claimed, in the lowest open chapter
function currentMission() {
  for (const p of progress) if (!p.claimed) return { ...missions.find((m) => m.id === p.id), have: p.have };
  return null;
}
const rewardText = (m) => [m.reward_cash && fmt(m.reward_cash) + "$", m.reward_coupons && count(m.reward_coupons, "كوبون", "كوبونات"), m.reward_energy && `+${m.reward_energy} طاقة`].filter(Boolean).join(" · ");
function mentorCard(compact = false) {
  const m = currentMission();
  if (!m) {
    const more = levels.some((l) => l.level > state.level) || missions.some((x) => x.chapter > state.level);
    return compact ? "" : `<div class="d-panel mentor"><img src="art/scene-mentor.jpg" alt=""><div><small>${MENTOR}</small><b>${more ? "استنى لما تكبر" : "خلّصت حكايتي"}</b><p>${more ? "خلّصت كل اللي عندي ليك دلوقتي. اطلع المستوى الجاي وتعالالي." : "اللي جاي محتاج حد أكبر مني. ربنا معاك."}</p></div></div>`;
  }
  const done = m.have >= m.need, parts = missions.filter((x) => x.chapter === m.chapter).length;
  const go = m.kind === "rob" ? `data-go="rob" data-mission-op="${m.target}"` : m.kind === "cafe" ? 'data-go="cafe"' : m.kind === "food_fill" ? 'data-go="food"' : 'data-go="rob"';
  const action = done ? `<button class="big" data-claim="${m.id}">استلم: ${rewardText(m)}</button>`
    : `<button class="mini" ${go}>روح نفّذ</button>`;
  return `<div class="d-panel mentor${done ? " ready" : ""}${compact ? " compact" : ""}">
    ${compact ? "" : `<img src="art/scene-mentor.jpg" alt="">`}
    <div><small>${MENTOR} · الفصل ${m.chapter}: ${CHAPTERS[m.chapter] || ""} · ${m.part}/${parts}</small><b>${esc(m.title)}</b>
      ${compact ? "" : `<p class="say">«${esc(m.story)}»</p>`}
      <div class="lv-row"><span>${esc(m.goal)}</span><div class="bar"><i style="width:${(m.have / m.need) * 100}%;--c:${done ? "var(--green)" : "var(--lamp)"}"></i></div><b class="num">${m.have}/${m.need}</b></div>
      ${done ? "" : `<small class="dim">الجايزة: ${rewardText(m)}</small>`}
      ${action}</div></div>`;
}
async function claim(id) {
  await act(async () => {
    const r = await api.claimMission(id);
    state = r.state;
    sfx("cash");
    fireworks();
    toast("المعلّم ادّاك: " + [r.cash && fmt(r.cash) + "$", r.coupons && count(r.coupons, "كوبون", "كوبونات"), r.energy && `+${r.energy} طاقة`].filter(Boolean).join(" · "));
  });
}

const bestOp = () => ops.filter((o) => isOpen(o) && o.energy <= state.energy && chanceOf(o) >= 70).sort((a, b) => b.pay * b.energy - a.pay * a.energy)[0];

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
  if (me && !me.isNew && state) [state, career] = await Promise.all([api.state().catch(() => state), api.careerCounts().catch(() => career)]);
  // anything can move the mentor's task forward, so ask again after every action
  if (me && !me.isNew && state) [progress, daily] = await Promise.all([api.myMissions().catch(() => progress), api.myDaily().catch(() => daily)]);
  if (me && !me.isNew && state) refill = await api.refillInfo().catch(() => refill);
  if (me && !me.isNew && state) await places.refresh();
  if (me && !me.isNew && state && screen === "gang") await gang.refresh();
  if (me && !me.isNew && state && (screen === "rob" || screen === "street")) await street.refresh();
  if (me && !me.isNew && state && screen === "workshops") await works.refresh();
  if (me && !me.isNew && state && ["cafe", "food", "clinic", "home"].includes(screen)) await fights.refresh(screen === "food" ? "food" : screen === "cafe" ? "cafe" : null);
  busy = false;
  render();
}

async function boot() {
  try {
    const session = await api.session();
    if (!session) { me = null; return render(); }
    me = (await api.profile(session.user.id)) || { id: session.user.id, isNew: true };
    perks = await api.classPerks().catch(() => []);
    if (!me.isNew) {
      [state, allOps, menu, ranks, levels, missions, events, dailyTasks, gear, owned] = await Promise.all([api.state(), api.operations(), api.menu(), api.leaderboard(), api.levels(), api.missions(), api.events(), api.dailyTasks(), api.gear(), api.myGear()]);
      exercises = await api.exercises().catch(() => []);
      career = await api.careerCounts().catch(() => career);
      refill = await api.refillInfo().catch(() => refill);
      await mod.load();
      await places.load();
      await gang.refresh();
      await street.refresh();
      await fights.refresh("cafe");
      heroes = await api.heroes().catch(() => []);
      [progress, daily] = await Promise.all([api.myMissions(), api.myDaily()]);
      round = (await api.rounds())[0];
      days = round ? await api.roundDays(round.no) : [];
      refreshOps();
    }
    const back = !me.isNew && keptScreen();
    if (back === "profile") { render(); profile.open(); }
    else if (back && back !== "home") go(back);
    else render();
  } catch (e) {
    root.innerHTML = `<div class="au"><div class="au-box"><p>${esc(e.message)}</p><button class="big" id="again">جرّب تاني</button></div></div>`;
    document.getElementById("again").onclick = boot;
  }
}

// where the player is, kept for this tab, so a refresh comes back to the same page
const keepScreen = (to) => { try { sessionStorage.setItem("capo-screen", to); } catch { /* private window */ } };
const keptScreen = () => { try { return sessionStorage.getItem("capo-screen"); } catch { return null; } };
function go(to) {
  screen = to;
  keepScreen(to);
  last = null;
  pathLevel = 0;
  fights.leave();
  scrollTo(0, 0);
  if (to === "gang") act(() => gang.refresh()).then(showScreen);
  else if (to === "mod" || to === "more") act(async () => { await mod.load(); if (to === "mod") await mod.refresh(); }).then(showScreen);
  else if (to === "workshops") act(async () => { await works.refresh(); }).then(showScreen);
  else if (to === "rob" || to === "street") act(async () => { await street.refresh(); }).then(showScreen);
  else if (to === "cafe" || to === "food" || to === "clinic") act(async () => {}).then(showScreen);
  else if (to === "rank" || to === "home" || to === "players") act(async () => { [ranks, heroes] = await Promise.all([api.leaderboard(), api.heroes().catch(() => heroes)]); await places.loadMedals(); await gang.refresh(); if (to === "rank") await loadRank(); }).then(showScreen);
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
  const times = all ? Math.floor(state.energy / o.energy) : 1, before = state.level;
  await act(async () => {
    screen = "rob";
    chosen = o.id;
    listOpen = false;
    remember();
    const total = { op: o.name, times: 0, wins: 0, reward: 0, arm: 0, brain: 0, jail: 0 };
    // one call for the whole run, so a full tank of 1000 doesn't mean hundreds of requests
    await suspense(o.name, chanceOf(o), async () => {
      const r = await api.robMany(id, times);
      state = r.state;
      Object.assign(total, { times: r.times, wins: r.wins, reward: r.reward, arm: r.arm, brain: r.brain, jail: r.jail_minutes });
    });
    total.line = total.wins ? winLine() : "";
    if (state.level > before) {
      const opened = allOps.filter((o) => !o.special && o.min_level > before && o.min_level <= state.level).map((o) => o.name);
      setTimeout(() => { sfx("intro"); fireworks(); toast(`طلعت مستوى ${state.level}: ${levelName()}${opened.length ? ` · اتفتحلك: ${opened.join(" و")}` : ""}`); }, 900);
    }
    last = total;
    if (total.wins) {
      sfx("cash");
      if (total.reward >= 2000) fireworks();
      toast("نجحت: +" + fmt(total.reward) + "$");
    }
    if (total.wins < total.times) {
      failed(total.jail);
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
    ${perkOf(picked.cls).note ? `<p class="perk-note"><b>${picked.cls} · ${perkOf(picked.cls).difficulty}</b><br>${perkOf(picked.cls).note}</p>` : ""}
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
    <div class="d-menu">${menuItem("home", "الرئيسية")}${menuItem("profile", "ملفي")}${menuItem("rob", "السرقة")}${menuItem("cafe", "القهوة")}${menuItem("food", "المطعم")}${menuItem("rank", "الترتيب")}${menuItem("players", "اللاعيبة")}${menuItem("guide", "إزاي تلعب")}</div>
    <span class="d-round" data-explain="day" role="button" tabindex="0">الجولة الأولى · <b class="num">يوم ${roundDay()} من ${roundDays()}</b> · <b class="num d-clock" data-clock dir="ltr">${timeNow()}</b></span>
    <button class="round-btn guide-btn" data-go="guide" aria-label="إزاي تلعب">${icon("book-open")}</button>
    <button class="round-btn" data-sound aria-label="${soundEnabled() ? "اقفل الصوت" : "شغّل الصوت"}">${icon(soundEnabled() ? "volume-2" : "volume-x")}</button>
    <button class="round-btn" data-out aria-label="خروج">${icon("log-out")}</button>
  </nav>`;
}

// the bar is the whole tank; the line marks where normal filling stops, and energy above it shows brighter
function energyBar() {
  const mark = (state.max_energy / tank()) * 100, w = Math.min(100, (state.energy / tank()) * 100);
  const split = state.energy > 0 ? (state.max_energy / state.energy) * 100 : 100; // where the normal part ends inside the fill
  return `<div class="bar e-bar${state.energy > state.max_energy ? " over" : ""}" style="--mark:${mark}%"><i style="width:${w}%;--split:${split}%"></i></div>`;
}

function hud() {
  // every number opens its explanation
  const tap = (key, label) => `data-explain="${key}" role="button" tabindex="0" aria-label="${label}: إيه ده؟"`;
  const bar = (key, label, value, max, color) => `<div ${tap(key, label)}><span>${label}</span><div class="bar"><i style="width:${(value / max) * 100}%;--c:${color}"></i></div><b class="num">${value}/${max}</b></div>`;
  const stat = (key, label, value) => `<div ${tap(key, label)}><dt>${label}</dt><dd class="num">${value}</dd></div>`;
  return `<header class="d-hud">
    <div class="d-me"><img class="avatar" src="${face(me.class, me.female, me.avatar)}" alt=""><div><button class="me-name" data-go="profile" title="ملفك الشخصي"><b>${nameTag(me.name, me.name_effect)}</b><small>مستوى ${state.level} · ${esc(levelName())} · ${me.class}</small></button><button class="mini explain-btn" data-explain="power">${icon("circle-help")} شرح أرقامك</button></div></div>
    <div class="d-bars"><div ${tap("energy", "الطاقة")}><span>الطاقة</span>${energyBar()}<b class="num">${state.energy}/${fmt(tank())}</b></div>${bar("fullness", "الشبع", state.fullness, 100, "var(--green)")}${bar("health", "الصحة", state.health, 100, "var(--blue)")}</div>
    <dl class="d-stats">${stat("cash", "الفلوس", fmt(state.cash) + "$")}${stat("respect", "الاحترام", fmt(state.respect))}${stat("arm", "دراع", state.skill_arm)}${stat("brain", "عقل", state.skill_brain)}${stat("charisma", "كاريزما", state.skill_charisma)}${stat("coupons", "الكوبونات", state.coupons > state.max_coupons ? fmt(state.coupons) : state.coupons + "/" + state.max_coupons)}<div class="stat-wallet" data-go="wallet" role="button" tabindex="0" aria-label="رصيدك"><dt>رصيد</dt><dd class="num">${fmt(places.balance())}</dd></div></dl>
  </header>`;
}

/* ---------- "explain my numbers": our own rules in our own words. Keep in step with the server ---------- */
const EXPLAIN = [
  ["مهاراتك", [
    ["class", "user", "شخصيتك", () => `<b>${me.class}</b>: ${perk().note}`],
    ["power", "biceps-flexed", "قوة سرقتك", () => `دراعك + عقلك + سلاحك = <b class="num">${robPower()}</b>. كل سرقة ليها قوة مطلوبة، وفرصتك = قوتك ÷ المطلوب (من 5% لـ 100%). علشان كده الرقم الأخضر جنب السرقة بيكبر كل ما تقوى.`],
    ["arm", "dumbbell", "الدراع", () => "العضلات والجرأة. نص قوة سرقتك، وبيزيد نقطة مع بعض السرقات الناجحة. وبعدين هيبقى أهم حاجة في الخناقة، وهيتمرّن في الجيم."],
    ["brain", "brain", "العقل", () => "التخطيط والهدوء. النص التاني من قوة سرقتك، وبيزيد نقطة مع بعض السرقات الناجحة. وهيتمرّن عند المعلّم لما التدريب يفتح."],
    ["charisma", "sparkles", "الكاريزما", () => "كلمتك ومعارفك. لسه مش بتفرق في السرقة لوحدك. ولو انت ريس شلّة، كل 10 كاريزما بيزوّدوا مكان في الشلّة (لحد 25)."],
  ]],
  ["أرقام تانية", [
    ["energy", "zap", "الطاقة", () => `كل سرقة بتاخد طاقة. الوقت بيرجّع 5 كل 3 دقايق، والقهوة والمطعم بيملوا، بس كلهم لحد <b class="num">${state.max_energy}</b> بس. "شحن كامل" في صفحة السرقة بيوصلك لـ <b class="num">${fmt(tank())}</b> بفلوس اللعبة والكوبونات. الخط اللي على الشريط هو حد الـ ${state.max_energy}.`],
    ["fullness", "soup", "الشبع", () => "كل أكلة أو مشروب بيزوّده، وبينزل نقطة كل دقيقة، وفي العيادة «مهضّم» بينزّله 50. لو وصل 100 هتنام 5 دقايق ومتعرفش تسرق ولا تطلب. اللعبة بتنبّهك قبل الطلب اللي هينيّمك، و\"املا طاقتي\" بيقف لوحده قبل النوم."],
    ["health", "heart-pulse", "الصحة", () => "بتنزل في الخناقات، وبترجع نقطة كل دقيقتين. لو وصلت صفر بتدخل المستشفى من 10 لـ 30 دقيقة. ولو أقل من 20 مينفعش تتخانق، والعيادة بتعالجك بفلوس اللعبة."],
    ["cash", "banknote", "الفلوس", () => `بتيجي من السرقة، ومهمات الحارة، والمشاريع، والتجارة. في البنك عندك <b class="num">${fmt(state.bank || 0)}$</b>. ولما الخناقات تفتح، اللي في إيدك بس هو اللي هيبقى معرض للسرقة.`],
    ["level", "trending-up", "المستوى", () => `كل مستوى ليه <b>شرطين</b>: احترام، وسرقات فردية ناجحة. لما تكمّلهم السيرفر بيطلّعك لوحده، واللي وصلتله مبينزلش. فيه 15 مستوى، وكل مستوى بيفتح 3 سرقات أصعب وبتكسّب أكتر، وأكبر السرقات كمان بتستنى يوم معيّن في الجولة. وكل مستوى بيزوّد أقصى كوبوناتك 20.`],
    ["respect", "crown", "الاحترام", () => "قيمتك دلوقتي، وبيزيد وينقص: كل نقطة مهارة (دراع وعقل وكاريزما) = 100، وكل 100$ في إيدك أو البنك = 1، وكل 20$ في المشاريع = 1، وكل لاعب تكسره = 1,000، ومعاهم اللي كسبته من الشغل الجماعي وكفالة الزميل. السلاح والدرع مبيحسبوش. الترتيب كله بالاحترام."],
    ["coupons", "ticket", "الكوبونات", () => `كل طلب في القهوة بكوبون، والشحن الكامل بكوبون لكل 100 طاقة. بتبدأ الجولة بـ 200، وبييجي كوبون كل 20 دقيقة (72 في اليوم الحقيقي) لحد <b class="num">${state.max_coupons}</b>. المطعم مبياخدش كوبونات.`],
    ["day", "clock", "يوم اللعبة", () => `كل يوم لعبة ليه خبر في الجريدة: "حملة" (أصعب وبيكسّب أكتر)، أو "موسم"، أو "سوق نايم"، أو "عفو عام" (حجز أقصر)، أو "قعدة حلوة" (القهوة والمطعم أرخص). وفي أيام فيها <b>"صيدة النهارده"</b>: سرقة خاصة بمكسب ×2 ليوم واحد بس. وآخر 8 أيام في الجولة كل سرقة بـ +50%. يوم اللعبة 6 ساعات، يعني 4 أيام لعبة في اليوم الحقيقي. الجولة دي <b class="num">${roundDays()}</b> يوم لعبة، والساعة اللي فوق هي <b>ساعة اللعبة</b>: بتجري 4 أضعاف الساعة العادية، واليوم فيها 24 ساعة. أيام اللعبة بتبدأ الساعة 12 و6 الصبح و12 و6 بالليل بتوقيت القاهرة.</p>${dayEnds() ? `<p>اليوم الجاي بعد <b class="num" data-until="${dayEnds()}">${clock(left(dayEnds()))}</b></p>` : ""}<p><b>مواعيد الأيام الجاية بتوقيت القاهرة:</b></p>${schedule()}<p>`],
  ]],
];
function explain(key) {
  const box = document.createElement("div");
  box.className = "ask";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "شرح أرقامك");
  box.innerHTML = `<div class="ex-card"><div class="ex-head"><b>شرح أرقامك</b><button class="round-btn" data-close aria-label="اقفل">${icon("x")}</button></div>
    ${EXPLAIN.map(([title, rows]) => `<h4>${title}</h4>${rows.map(([k, ic, name, text]) => `<div class="ex-row${k === key ? " on" : ""}" id="ex-${k}">${icon(ic)}<div><b>${name}</b><p>${text()}</p></div></div>`).join("")}`).join("")}</div>`;
  const close = () => box.remove();
  box.onclick = (e) => { if (e.target === box || e.target.closest("[data-close]")) close(); };
  box.onkeydown = (e) => { if (e.key === "Escape") close(); };
  document.body.append(box);
  drawIcons();
  box.querySelector("[data-close]").focus();
  box.querySelector(".ex-row.on")?.scrollIntoView({ block: "center" });
}

// on a phone the numbers scroll away, so a slim bar keeps energy, fullness and cash in sight
function miniBar() {
  const meter = (ic, label, value, max, color) => `<div class="m-meter" aria-label="${label} ${value} من ${max}">${icon(ic)}<div class="bar"><i style="width:${(value / max) * 100}%;--c:${color}"></i></div><b class="num">${value}/${max}</b></div>`;
  return `<div class="m-bar"><div class="m-meter" aria-label="الطاقة ${state.energy} من ${tank()}">${icon("zap")}${energyBar()}<b class="num">${state.energy}/${fmt(tank())}</b></div>${meter("soup", "الشبع", state.fullness, 100, "var(--green)")}<b class="num m-cash">${fmt(state.cash)}$</b></div>`;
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
  ? `<button class="ptile${(INSIDE[screen] || screen) === k ? " on" : ""}" data-go="${k}"><img src="${k === "profile" ? face(me.class, me.female, me.avatar) : `art/${art}.jpg`}" style="object-position:${pos}" alt=""><span>${label}</span></button>`
  : `<button class="ptile soon" data-soon="${label}"><img src="art/${art}.jpg" style="object-position:${pos}" alt=""><em>قريب</em><span>${label}</span></button>`).join("")}</nav>`;

const dock = () => {
  const item = (k, ic, label) => `<button data-go="${k}" class="${screen === k ? "on" : ""}">${icon(ic)}${label}</button>`;
  return `<nav class="b-dock">${item("home", "newspaper", "الرئيسية")}${item("cafe", "coffee", "القهوة")}
    <button class="fab" data-go="rob">اسرق</button>${item("food", "soup", "المطعم")}${item("rank", "trophy", "الترتيب")}</nav>`;
};

// portrait art beside the content on computers, a banner on phones
const page = (art, ic, kicker, title, sub, content) => `<section class="page"><img class="scene" src="art/${art}.jpg" alt="">
  <div class="content"><div class="g-head"><div class="q-sign">${icon(ic)}</div><div><span class="title">${kicker}</span><h2>${title}</h2><div class="sub">${sub}</div></div></div>${content}</div></section>`;

/* ---------- today's heroes: the newspaper names the day's best (and unluckiest); a finished day gives badges ---------- */
let heroes = [];
const HERO_KINDS = { wins: ["trophy", "أكتر سرقات ناجحة", (v) => fmt(v) + " سرقة"], earn: ["banknote", "أكبر مكسب", (v) => fmt(v) + "$"], fails: ["frown", "قلبه جامد (أكتر فشل)", (v) => fmt(v) + " مرة"] };
function heroesBox() {
  const row = (period) => Object.entries(HERO_KINDS).map(([k, [ic, label, val]]) => {
    const h = heroes.find((x) => x.period === period && x.kind === k);
    return `<div class="hero${h && h.name === me.name ? " me" : ""}">${icon(ic)}<small>${label}</small><b>${h ? esc(h.name) : "لسه محدش"}</b>${h ? `<span class="num">${val(h.value)}</span>` : ""}</div>`;
  }).join("");
  const y = heroes.some((h) => h.period === "yesterday");
  return `<div class="heroes"><div class="news-mast small"><h4>أبطال النهارده <small>لحد دلوقتي · واللي يفضل الأول لآخر اليوم ياخد شارة ⭐</small></h4></div><div class="hero-row">${row("today")}</div>
    ${y ? `<div class="news-mast small"><h4>أبطال إمبارح <small>خدوا شارتهم</small></h4></div><div class="hero-row past">${row("yesterday")}</div>` : ""}</div>`;
}

const places = createPlaces({
  api, me: () => me, perk: () => perk(), state: () => state, setState: (s) => (state = s), act: (fn) => act(fn), ask: (...a) => ask(...a),
  page: (...a) => page(...a), count: (...a) => count(...a), day: () => roundDay(), render: () => render(),
  dayStart: (d) => (round ? new Date(new Date(round.starts_at).getTime() + (d - 1) * GAME_DAY).toISOString() : null),
});

const gang = createGang({
  api, me: () => me, state: () => state, setState: (s) => (state = s), act: (fn) => act(fn), ask: (...a) => ask(...a),
  page: (...a) => page(...a), count: (...a) => count(...a), render: () => render(),
});

/* ---------- the career: the fifteen levels as a ladder. Respect is the only condition, and no level takes anything away ---------- */
let pathLevel = 0; // the level opened on the ladder; 0 = the next one
const careerTabs = () => `<div class="g-tabs career-tabs">${[["path", "السلّم"], ["hara", "المهمات"], ["badges", "الإنجازات"]]
  .map(([k, label]) => `<button data-go="${k}" class="${screen === k ? "on" : ""}">${label}</button>`).join("")}</div>`;
// everything a level opens, worked out from the game's own lists
function levelOpens(n) {
  const robberies = allOps.filter((o) => !o.special && o.min_level === n);
  const districts = Object.keys(DISTRICTS).filter((k) => DISTRICT_LEVEL(k) === n).map((k) => DISTRICTS[k]);
  const weapons = gear.filter((x) => x.min_level === n).map((x) => x.name);
  const projects = places.projectList().filter((x) => x.min_level === n).map((x) => x.name);
  return [
    districts.length && ["map", "حي جديد", districts.join(" و")],
    robberies.length && ["venetian-mask", "سرقات", robberies.map((o) => o.name).join("، ")],
    weapons.length && ["swords", "في ورشة الأسطى", weapons.join("، ")],
    projects.length && ["store", "مشاريع", projects.join("، ")],
    n === 5 && ["users", "الشلّة", "تقدر تعمل شلّتك"],
    n <= 10 && ["list-checks", "المهمات", "3 مهمات حارة جديدة"],
    ["ticket", "الكوبونات", `أقصى عدد ${300 + (n - 1) * 20}`],
  ].filter(Boolean);
}
function pathScreen() {
  const top = levels.length ? levels[levels.length - 1].level : state.level;
  const sel = levels.find((l) => l.level === (pathLevel || Math.min(top, state.level + 1))) || levels[0];
  if (!sel) return careerTabs() + '<p class="dim">مقدرناش نوصل للمستويات. جرّب تاني بعد شوية.</p>';
  const done = sel.level <= state.level;
  const node = (l) => {
    const here = l.level === state.level, past = l.level < state.level, next = l.level === state.level + 1;
    return `<button class="step${past ? " done" : here ? " now" : next ? " next" : ""}${l.level === sel.level ? " sel" : ""}" data-level="${l.level}" aria-pressed="${l.level === sel.level}">
      <span class="step-dot num">${past ? icon("check") : l.level}</span><span class="step-name"><b>${esc(l.name)}</b><small>${past ? "خلصته" : here ? "انت هنا" : next ? `الجاي · ${progressOf(l)}%` : `${fmt(l.respect)} احترام`}</small></span></button>`;
  };
  return careerTabs() + page("scene-city", "trending-up", "طريقك في البلد", "المسيرة", `انت مستوى <b class="num">${state.level}</b> · ${esc(levelName())} · احترامك <b class="num">${fmt(state.respect)}</b>`,
    `<div class="d-panel"><h4>مستوى ${sel.level} · ${esc(sel.name)} <small>${done ? "وصلتله" : "لسه"}</small></h4>
       ${done ? "" : needsOf(sel).map(needRow).join("")}
       ${done ? "" : '<p class="dim">لازم الشرطين، والترقية بتحصل لوحدها. واللي وصلتله مبينزلش.</p>'}
       <div class="opens">${levelOpens(sel.level).map(([ic, label, text]) => `<div>${icon(ic)}<span><b>${label}</b><small>${esc(text)}</small></span></div>`).join("")}</div>
       ${done ? "" : '<button class="mini" data-go="rob">روح اسرق</button>'}</div>
     <div class="ladder">${levels.map(node).join("")}</div>`);
}

/* ---------- places that hold other places ---------- */
const hubCard = (attrs, art, pos, title, text, soon) => `<button class="hub-card${soon ? " soon" : ""}" ${attrs}><img src="art/${art}.jpg" style="object-position:${pos}" alt="">${soon ? "<em>قريب</em>" : ""}<b>${title}</b><small>${text}</small></button>`;
const hubScreen = (ic, title, cards) => `<section class="hub"><h2>${icon(ic)} ${title}</h2><div class="hub-grid">${cards.join("")}</div></section>`;
const underScreen = () => hubScreen("moon-star", "العالم السفلي", [
  hubCard('data-go="workshop"', "scene-workshop", "65% 60%", "السوق السودا", "سلاح ودرع بفلوس اللعبة"),
  hubCard('data-soon="رجالتك"', "scene-gang", "50% 55%", "رجالتك", "شغّل ناس يجيبولك دخل", true),
  hubCard('data-go="store"', "district-port", "50% 40%", "البضاعة المهربة", "اشتري رخيص وبيع غالي"),
  hubCard('data-go="workshops"', "scene-projects", "50% 60%", "الورش", "بتنتج بضاعة وانت نايم"),
  hubCard('data-go="harbor"', "scene-quay", "50% 70%", "رصيف المراكب", "مواعيد المراكب ومعلومة القبطان"),
]);
const moreScreen = () => hubScreen("ellipsis", "المزيد", [
  hubCard('data-go="wallet"', "district-towers", "50% 45%", "رصيدك", "الرصيد والأكواد"),
  hubCard('data-go="guide"', "scene-mentor", "50% 45%", "إزاي تلعب", "كل اللي محتاجه علشان تبدأ"),
  hubCard('data-link="terms.html"', "scene-city", "45% 45%", "شروط اللعب", "قوانين البلد"),
  hubCard('data-link="privacy.html"', "district-hara", "50% 60%", "الخصوصية", "بنعمل إيه ببياناتك"),
  ...(mod.role() ? [hubCard('data-go="mod"', "scene-elders", "70% 40%", "الإشراف", "البلاغات والصور")] : []),
]);

const works = createWorks({
  api, state: () => state, setState: (s) => (state = s), act: (fn) => act(fn), ask: (...a) => ask(...a),
  page: (...a) => page(...a), goodName: (id) => places.goodName(id), render: () => render(),
  balance: () => places.balance(), perks: () => places.perks(),
});

const street = createStreet({
  api, me: () => me, state: () => state, setState: (s) => (state = s), act: (fn) => act(fn), ask: (...a) => ask(...a),
  page: (...a) => page(...a), count: (...a) => count(...a), render: () => render(), refill: () => refillButton(),
});

const fights = createFights({
  api, state: () => state, setState: (s) => (state = s), act: (fn) => act(fn), ask: (...a) => ask(...a),
  page: (...a) => page(...a), count: (...a) => count(...a), render: () => render(), balance: () => places.balance(), perks: () => places.perks(),
});

// above the robbery picker: what the player is working towards, so every job shows its point
function goalsPanel() {
  const n = nextLevel(), m = places.nextMission();
  if (!n && !m) return "";
  return `<div class="d-panel daily goals"><h4>أهدافك <small>اسرق علشان تخلّصها</small></h4>
    ${n ? `<button class="goal" data-go="path"><b>مستوى ${n.level} · ${esc(n.name)}</b>${needsOf(n).filter(([, have, need]) => have < need).slice(0, 2).map(needRow).join("")}</button>` : ""}
    ${m ? `<button class="goal" data-go="hara"><b>${esc(m.title)}</b>${needRow(["المهمة", m.have, m.need])}</button>` : ""}</div>`;
}

/* ---------- screens ---------- */
// the events of the day, each with its picture: what is happening now and where to go for it. No dice, no luck games
const EVENT_ART = { normal: "district-hara", crackdown: "scene-jail", season: "district-towers", slump: "scene-cafe", amnesty: "scene-jail", cafe_deal: "scene-cafe", final: "scene-city" };
// the same prizes the server pays when the round ends. Each place wins something of its own
const BOARDS = {
  respect: { kind: "overall", title: "أبطال الاحترام", places: [
    [3000, "يسمّي صيدة النهارده، وكارت باسمه قدام الكل، وإطار دهبي وتأثير «تاج البطل»"],
    [2000, "معلومة القبطان ببلاش، وإطار فضي"],
    [1000, "5 مرات «خلّص دلوقتي» ببلاش، وإطار برونزي"],
    [500, "تغيير اسم زيادة"],
    [500, "صورة مميزة محدش غيره يختارها"]] },
  scam: { kind: "scam", title: "أوائل النصابين", places: [
    [2000, "بوستر «مطلوب القبض عليه» بصورته قدام الكل، وإطار أحمر"],
    [1500, "10 مرات خروج من الحجز ببلاش، وإطار بنفسجي"],
    [800, "10 مرات خروج من المستشفى ببلاش، وإطار أزرق"],
    [400, "علاج كامل ببلاش مرة كل يوم"],
    [250, "تأثير اسم «وش الليل»"]] },
};
const boardList = ({ kind, title, places: list }) => `<span class="pn-board ${kind}"><span>${title}</span>${list.map(([money, perk], i) => `<span><b class="num">#${i + 1}</b> <b class="num">${fmt(money)}</b> رصيد · ${perk}</span>`).join("")}</span>`;
const evCard = (to, art, tag, title, text, cls = "", extra = "") => `<button class="nc ev${cls}" data-go="${to}"${extra}><img class="nc-img" src="art/${art}.jpg" alt=""><span class="nc-txt"><small>${tag}</small><b>${title}</b><span>${text}</span></span><i class="nc-go">‹</i></button>`;
// the prizes close the newspaper, so everyone keeps them in sight until the round ends
const CUP = '<img class="pn-cup" src="art/trophy.png" alt="">';
function prizeNews() {
  const ends = round && new Date(round.ends_at), days = ends ? Math.max(0, Math.ceil((ends - Date.now()) / 864e5)) : 0;
  return `<button class="prize-news" data-go="rank"><span class="pn-txt">
    <b>${icon("trophy")} اكسب رصيد آخر الجولة!</b>
    <small>${days ? `فاضل ${count(days, "يوم", "أيام")} على آخر الجولة` : "آخر يوم في الجولة"} · دوس وشوف انت فين. المزايا للجولة الجاية.</small>
    ${boardList(BOARDS.respect)}${boardList(BOARDS.scam)}</span>${CUP}</button>`;
}
function famous() {
  const all = places.medals(), last = Math.max(0, ...all.map((x) => x.round_no));
  const of = (kind) => all.find((x) => x.round_no === last && x.kind === kind && x.rank === 1);
  const poster = (x, cls, tag, text) => x ? `<button class="famous ${cls}" data-profile="${esc(x.name)}"><small>${tag}</small><img src="${face(x.class, x.female, ranks.find((r) => r.name === x.name)?.avatar)}" alt=""><b>${esc(x.name)}</b><span>${text}</span></button>` : "";
  const cards = poster(of("overall"), "champ", "بطل الجولة", "كبير البلد لحد ما الجولة الجاية تخلص") + poster(of("scam"), "wanted", "مطلوب القبض عليه", "كبير النصابين. اللي يشوفه ياخد باله من جيبه");
  return cards ? `<div class="famous-row">${cards}</div>` : "";
}
function dayNews() {
  const e = ev(), c = catchOp(), ends = dayEnds(), q = places.quay(), next = q?.next?.[0];
  const left6 = ends ? `<b class="num" data-until="${ends}">${clock(left(ends))}</b>` : "";
  const ship = q?.now ? evCard("harbor", "district-port", "رصيف المراكب", "مركب في الميناء", `عايز ${esc(places.goodName(q.now))} وبيدفع أغلى. هيمشي مع آخر اليوم.`, " ev-hot")
    : next ? evCard("harbor", "scene-quay", "رصيف المراكب", `المركب الجاي يوم ${next.day}`, "جهّز البضاعة من دلوقتي، والقبطان عارف هو عايز إيه.") : "";
  return `<div class="news-mast small"><h4>الأحداث <small>يوم ${roundDay()} · فاضل ${left6}</small></h4></div>
    <div class="nc-grid">
      ${evCard("rob", EVENT_ART[e.kind] || "district-hara", "خبر اليوم", esc(e.name), esc(e.note), ` ev-${e.kind}`)}
      ${c ? evCard("rob", `district-${c.district}`, "صيدة النهارده · بس لحد آخر اليوم", esc(c.name), isOpen(c) ? `فرصتك ${chanceOf(c)}% · حوالي ${fmt(average(c))}$ (مكسب ×2)` : `بتتفتح في مستوى ${c.min_level}`, " ev-hot", ` data-mission-op="${c.id}"`) : ""}
      ${ship}
      ${evCard("street", "scene-gang", "شغل الرجالة", "العصابات مستنياك", "انضم لعصابة، واقبل، ونفّذ. من غير ما تستنى حد.")}
    </div>`;
}

function homeScreen() {
  const best = bestOp();
  const card = (to, art, tag, title, text, cls = "") => `<button class="nc${cls}" data-go="${to}"><img class="nc-img" src="art/${art}.jpg" alt=""><span class="nc-txt"><small>${tag}</small><b>${title}</b><span>${text}</span></span><i class="nc-go">‹</i></button>`;
  const top = ranks[0];
  return `<div class="home">
    <article class="paper">
      <div class="news-mast"><h3>جريدة البلد</h3><small>دوس على أي خبر تروح لمكانه</small></div>
      ${famous()}
      ${dayNews()}
      ${heroesBox()}
      <div class="nc-grid">
        ${card("rank", "scene-elders", "الترتيب", top ? `الأول دلوقتي: ${esc(top.name)}` : "لسه مفيش ترتيب", top ? `${fmt(top.respect)} احترام · في الترتيب ${ranks.length} ${ranks.length > 2 && ranks.length <= 10 ? "لاعيبة" : "لاعب"}` : "أول سرقة ناجحة بتحطك فيه", " wide shine")}
        ${card("rob", "district-towers", "السرقة", `${allOps.filter((o) => !o.special).length} سرقة في 5 أحياء`, "كل نجاح بيزوّد فلوسك واحترامك")}
        ${card("cafe", "scene-cafe", "القهوة", "الطاقة خلصت؟", "15 مشروب، كل طلب بكوبون")}
        ${card("food", "scene-elders", "المطعم", "أكلة تشحن أكتر", "15 أكلة بالفلوس، بس بتشبّع")}
      </div>
      ${prizeNews()}
    </article>
    <aside class="side">
      ${welcomeCard()}
      ${fights.news()}
      ${gang.notice()}
      ${mentorCard()}
      ${dailyPanel()}
      <button class="go-rob" data-go="rob" ${best ? `data-quick="${best.id}"` : ""}><span>روح اسرق</span><small>${best ? `${esc(best.name)} · فرصتك ${chanceOf(best)}% · طاقتك ${state.energy}` : "شوف العمليات اللي تناسب طاقتك"}</small></button>
      <div class="d-panel"><h4>أول 3 <small>بالاحترام</small></h4>${ranks.slice(0, 3).map(rankRow).join("") || '<p class="dim">لسه مفيش لاعيبة.</p>'}</div>
      ${levelPanel()}
      <div class="d-panel"><h4>لسه جاي</h4><p class="dim">الحلبة، والمدينة، والحرب، ورجالتك. المربعات المقفولة فوق هتفتح مرحلة ورا مرحلة.</p></div>
    </aside></div>`;
}

function jailScreen() {
  return page("scene-jail", "siren", "قسم شرطة الحارة", "انت في الحجز", "مفيش سرقة ولا طلبات لحد ما تخرج",
    `${resultCard()}<div class="d-panel center-box lose"><small>فاضل على خروجك</small><span class="timer num" data-until="${state.jail_until}">${clock(left(state.jail_until))}</span></div>
     <button class="big" data-bail ${state.cash < bailCost() ? "disabled" : ""}>ادفع الكفالة · ${fmt(bailCost())}$</button>
     <p class="dim">السعر بيقل كل ما الوقت يعدي.</p>
     ${fights.skipButton()}`);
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
const average = (o) => Math.round(o.pay * o.energy * 3 * ev().gain_mult * (o.special ? 2 : 1));
const FILTERS = [["all", "الكل"], ["can", "تقدر عليها دلوقتي"], ["sure", "مضمونة"], ...Object.entries(DISTRICTS)];
// open robberies first (best chance on top), then the locked ones by the level that opens them
const filtered = () => ops
  .filter((o) => filter === "all" || (filter === "can" ? isOpen(o) && o.energy <= state.energy : filter === "sure" ? isOpen(o) && chanceOf(o) >= 100 : o.district === filter))
  .sort((a, b) => isOpen(b) - isOpen(a) || (isOpen(a) ? chanceOf(b) - chanceOf(a) || average(b) - average(a) : a.min_level - b.min_level || a.power - b.power));
function opLine(o, starred) {
  const c = chanceOf(o);
  const chip = isOpen(o) ? `<span class="chance" style="--c:${chanceColor(c)}">فرصتك ${c}%</span>` : `<span class="chance locked">${icon("lock")} ${lockText(o)}</span>`;
  return `${chip}<span class="op-text"><b>${starred ? "★ " : ""}${esc(o.name)}${o.special ? ` <em class="catch-tag">صيدة النهارده ×2</em>` : ""}</b>
    <small><span style="color:${DISTRICT_COLOR[o.district]}">${DISTRICTS[o.district]}</span> · ${icon("zap")} ${o.energy} · ${icon("biceps-flexed")} ${o.power} · حوالي ${fmt(average(o))}$</small></span>`;
}

// the full refill: up to the tank, for game money and coupons, priced on what is missing
function refillButton() {
  const p = refillPlan(), full = state.energy >= tank();
  const why = full ? "طاقتك على الآخر" : state.coupons < 1 ? "محتاج كوبون (كوبون لكل 100 طاقة)" : !p.fill ? "فلوسك مش كفاية" : "";
  return `<button class="refill" data-refill ${why ? "disabled" : ""}>${icon("zap")}<span><b>شحن كامل لحد ${fmt(tank())}</b>
    <small>${why || `+${fmt(p.fill)} طاقة · ${fmt(p.cost)}$ · ${count(p.coupons, "كوبون", "كوبونات")}`}</small></span></button>`;
}
async function fullRefill() {
  const p = refillPlan();
  if (busy || !p.fill) return;
  const short = p.fill < tank() - state.energy ? `<p>الكوبونات أو الفلوس مش مكفية للآخر، فهتوصل لـ ${fmt(state.energy + p.fill)} بس.</p>` : "";
  if (!(await ask("شحن كامل", `<p>هتدفع <b class="num">${fmt(p.cost)}$</b> و<b class="num">${count(p.coupons, "كوبون", "كوبونات")}</b>، وطاقتك هتبقى <b class="num">${fmt(state.energy + p.fill)}</b>.</p>${short}`, "اشحن", "لأ"))) return;
  await act(async () => { const r = await api.fullRefill(); state = r.state; sfx("cash"); toast(`+${fmt(r.energy)} طاقة`); });
}

function robScreen() {
  const list = filtered();
  const sure = ops.filter((o) => isOpen(o) && chanceOf(o) >= 100 && o.energy <= state.energy).sort((a, b) => average(b) - average(a))[0];
  const open = list.filter(isOpen);
  const op = open.find((o) => o.id === chosen) || open.find((o) => o === sure) || open[0];
  const times = op ? Math.floor(state.energy / op.energy) : 0;
  const art = ["all", "can", "sure"].includes(filter) ? "district-" + (op?.district || "hara") : "district-" + filter;
  const lockedHere = !op && list.length ? `<p class="hint">${icon("lock")} ${DISTRICTS[filter] || "السرقات دي"} بيتفتح في ${lockText(list[0])}. كمّل سرقات في الأحياء المفتوحة.</p>
    <div class="pick-list">${list.map((o) => `<button disabled>${opLine(o)}</button>`).join("")}</div>` : "";
  const picker = op ? `
    <button class="pick${listOpen ? " open" : ""}" data-open aria-expanded="${listOpen}">${opLine(op, op === sure)}<i class="arrow">${listOpen ? "▲" : "▼"}</i></button>
    ${listOpen ? `<div class="pick-list">${list.map((o) => isOpen(o) ? `<button data-pick="${o.id}" class="${o.id === op.id ? "on" : ""}">${opLine(o, o === sure)}</button>` : `<button disabled>${opLine(o)}</button>`).join("")}</div>` : ""}
    <label class="use-all"><input type="checkbox" id="use-all" ${useAll ? "checked" : ""}> استخدم كل الطاقة</label>
    <button class="big rob-go" data-rob="${op.id}" ${times ? "" : "disabled"}>${!times ? "الطاقة مش كفاية" : useAll && times > 1 ? `اسرق ×${times}` : "اسرق"}</button>`
    : lockedHere || '<p class="dim">مفيش سرقات بالفلتر ده دلوقتي.</p>';
  return page(art, "venetian-mask", `${allOps.filter((o) => !o.special).length} سرقة في بلد المعلّمين`, "اختار السرقة", `طاقتك <b class="num">${state.energy}/${fmt(tank())}</b> · قوة سرقتك <b class="num">${robPower()}</b>`,
    `<div class="g-tabs">${FILTERS.map(([k, v]) => `<button data-filter="${k}" class="${filter === k ? "on" : ""}">${v}</button>`).join("")}</div>
     ${ev().kind !== "normal" ? `<div class="hint">${icon("newspaper")} <b>${esc(ev().name)}:</b> ${esc(ev().note)}</div>` : ""}
     ${goalsPanel()}
     ${refillButton()}
     ${resultCard()}
     ${mentorCard(true)}
     <div class="d-panel">${picker}</div>
     <button class="refill" data-go="gang">${icon("users")}<span><b>سرقة الشلّة</b><small>3 أعضاء مع بعض، وجزء للخزنة</small></span></button>
     ${street.summary()}
     ${levelPanel(true)}
     <div class="d-panel"><h4>أحياء البلد <small>كل حي بيتفتح بمستوى</small></h4>
       <div class="dists">${Object.entries(DISTRICTS).map(([k, v]) => {
         const need = DISTRICT_LEVEL(k), shut = state.level < need;
         return `<button class="dist${filter === k ? " on" : ""}${shut ? " locked" : ""}" data-filter="${k}" style="--c:${DISTRICT_COLOR[k]}"><img src="art/district-${k}.jpg" alt=""><b>${shut ? icon("lock") + " " : ""}${v}</b><small>${shut ? `بيتفتح في مستوى ${need}` : `${RISK[k]} · ${ops.filter((o) => o.district === k).length} سرقات`}</small></button>`;
       }).join("")}</div></div>`);
}

const makesSleepy = (m) => state.fullness + m.fill >= 100;
function sleepHint(venue) {
  const items = menu.filter((m) => m.venue === venue), heavy = items.filter(makesSleepy).length;
  if (!heavy) return "";
  const what = heavy === items.length ? "أي طلب دلوقتي هينيّمك" : "في طلبات هتنيّمك";
  return `<div class="hint">الشبع عالي (${state.fullness}/100): ${what} 5 دقايق.</div>`;
}

// a small yes/no box, so nothing that costs or puts you to sleep happens by a stray tap. `text` is trusted HTML
const confirmSleep = (name) => ask(esc(name), "<p>الطلب ده هيكمّل الشبع: هتنام 5 دقايق، ومفيش سرقة ولا طلبات لحد الصحيان.</p>", "اطلب ونام", "لأ، بعدين");
function ask(title, text, yes, no) {
  return new Promise((done) => {
    const box = document.createElement("div");
    box.className = "ask";
    box.setAttribute("role", "alertdialog");
    box.setAttribute("aria-label", "تأكيد");
    box.innerHTML = `<div class="ask-card"><b>${title}</b>${text}
      <button class="big" data-yes>${yes}</button><button class="big alt" data-no>${no}</button></div>`;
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
  const why = full ? "طاقتك مليانة دلوقتي." : cafe && state.coupons < 1 ? "خلصت كوبوناتك. بييجي كوبون كل 20 دقيقة، أو روح المطعم." : "";
  return page(cafe ? "scene-cafe" : "scene-elders", cafe ? "coffee" : "soup", cafe ? "الحارة القديمة" : "عربية وقعدة",
    cafe ? "القهوة" : "المطعم", cafe ? "كل طلب بكوبون" : "بالفلوس بس، وبيشبّع أكتر",
    `<p class="dim">لو الشبع وصل 100 هتنام 5 دقايق.</p>
     ${ev().price_mult < 1 ? `<div class="hint">${icon("badge-percent")} <b>${esc(ev().name)}:</b> كل الأسعار هنا بخصم ${Math.round((1 - ev().price_mult) * 100)}% النهارده.</div>` : ""}
     ${why ? `<div class="hint">${why}</div>` : sleepHint(venue)}
     ${fillButton(venue)}
     ${fights.news()}
     ${fights.here()}
     <div class="list">${menu.filter((m) => m.venue === venue).map((m) => {
       const off = full || state.cash < priceOf(m) || (cafe && state.coupons < 1), warn = state.fullness + m.fill >= 100, fav = favOf(venue) === m.id;
       return `<div class="op-row"><button class="star${fav ? " on" : ""}" data-fav="${m.id}" data-venue="${venue}" aria-pressed="${fav}" aria-label="${fav ? "شيل" : "خلّي"} ${esc(m.name)} ${fav ? "من" : ""} المفضل">${fav ? "★" : "☆"}</button>
         <button class="op" data-order="${m.id}" ${off ? "disabled" : ""}><div><b>${esc(m.name)} <em>${esc(m.note)}</em></b><small>+${m.energy} طاقة · شبع +${m.fill} · ${fmt(priceOf(m))}$${warn ? ' · <span class="sleepy">هتنام بعدها</span>' : ""}</small></div><span class="go">اطلب</span></button></div>`;
     }).join("")}</div>`);
}

// "fill me up": the favourite item (starred, remembered on this device) again and again up to the normal limit
const favOf = (venue) => { try { return Number(localStorage.getItem("capo-fav-" + venue)) || 0; } catch { return 0; } };
const setFav = (venue, id) => { try { localStorage.setItem("capo-fav-" + venue, favOf(venue) === id ? "" : id); } catch { /* private window */ } };
function fillButton(venue) {
  const m = menu.find((x) => x.id === favOf(venue) && x.venue === venue);
  if (!m) return `<div class="hint">دوس ☆ جنب صنفك المفضل، ويظهرلك زرار "املا طاقتي" يطلبه كذا مرة لحد ${state.max_energy} طاقة من غير ما تنام.</div>`;
  const p = fillPlan(m);
  const why = state.energy >= state.max_energy ? `طاقتك مليانة (${state.max_energy})` : !p.times ? (state.fullness + m.fill >= 100 ? "الشبع عالي، الصنف ده هينيّمك" : state.cash < priceOf(m) ? "فلوسك مش كفاية" : "خلصت كوبوناتك") : "";
  return `<button class="refill" data-fill="${m.id}" ${why ? "disabled" : ""}>${icon("zap")}<span><b>املا طاقتي بـ ${esc(m.name)}</b>
    <small>${why || `×${p.times} · ${fmt(p.cost)}$${p.coupons ? ` · ${count(p.coupons, "كوبون", "كوبونات")}` : ""} · طاقتك هتبقى ${p.energy} والشبع ${p.fullness}`}</small></span></button>`;
}
async function fillUp(id) {
  const m = menu.find((x) => x.id === id);
  if (busy || !m) return;
  const p = fillPlan(m);
  if (!p.times) return;
  const short = p.energy < state.max_energy ? `<p>مش هتوصل لـ ${state.max_energy}، علشان ${p.fullness + m.fill >= 100 ? "الشبع هيوصل للنوم" : "الفلوس أو الكوبونات مش مكفية"}.</p>` : "";
  if (!(await ask(`املا طاقتي بـ ${esc(m.name)}`, `<p>هتطلب <b class="num">${count(p.times, "مرة", "مرات")}</b> بـ <b class="num">${fmt(p.cost)}$</b>${p.coupons ? ` و<b class="num">${count(p.coupons, "كوبون", "كوبونات")}</b>` : ""}. طاقتك هتبقى <b class="num">${p.energy}</b> والشبع <b class="num">${p.fullness}</b>.</p>${short}`, "اطلب", "لأ"))) return;
  await act(async () => { const r = await api.fillUp(id); state = r.state; sfx("join"); toast(`بالهنا والشفا ×${r.times}`); });
}

function rankRow(r, i) {
  return `<div class="rank-row${r.name === me.name ? " me" : ""}"><b class="rk num">${["🥇", "🥈", "🥉"][i] || i + 1}</b><img class="avatar small" src="${face(r.class, r.female, r.avatar)}" alt=""><div class="who"><b>${flag(r.country)} ${nameTag(r.name, r.name_effect)}</b><small>${esc(r.class)} · مستوى ${r.level}</small></div><b class="num">${fmt(r.respect)} <small>احترام</small></b></div>`;
}

/* the ranking page: a podium for the first three, then the rest; filters for country, character, level and name */
const rankBy = { mine: false, cls: "", level: "", search: "" };
let rankList = null, gangRanks = [];
const RANK_KINDS = [["respect", "الاحترام", "احترام"], ["scam", "أوائل النصابين", "كسر"], ["robbers", "الحرامية", "سرقة"], ["gangs", "الشلل", "احترام"]];
const loadRank = () => (rankTab === "scam" ? scammers.refresh() : loadRanks());
async function loadRanks() {
  if (rankTab === "gangs") gangRanks = await api.gangs();
  else rankList = await api.rankings(rankTab, rankBy.mine ? me.country : null, rankBy.cls || null, rankBy.level ? Number(rankBy.level) : null, rankBy.search.trim() || null);
}
function rankCard(r, big) {
  const unit = RANK_KINDS.find((k) => k[0] === rankTab)[2];
  return `<div class="rk-card${big ? ` rk-top p${r.rank}` : ""}${r.name === me.name ? " me" : ""}" data-profile="${r.name === me.name ? "" : esc(r.name)}" role="button" tabindex="0">
    <b class="rk-no num">${big ? ["🥇", "🥈", "🥉"][r.rank - 1] : "#" + r.rank}</b>
    <span class="p-face"><img class="avatar${big ? "" : " small"}" src="${face(r.class, r.female, r.avatar)}" alt=""><i class="dot${r.online ? " on" : ""}"></i></span>
    <span class="rk-who"><b>${flag(r.country)} ${nameTag(r.name, r.name_effect)}</b><small>${esc(r.class)} - ${r.level}${r.medals ? ` · 🏅 ${r.medals}` : ""}</small><small>الاحترام: <span class="num">${fmt(r.respect)}</span></small></span>
    ${rankTab === "respect" ? "" : `<span class="rk-val"><b class="num">${fmt(r.value)}</b><small>${unit}</small></span>`}</div>`;
}
const prizePanel = (tab) => `<div class="d-panel prizes"><h4>جوايز آخر الجولة <small>المزايا للجولة الجاية</small></h4>${boardList(BOARDS[tab])}</div>`;
function rankScreen() {
  const tabs = `<div class="g-tabs rank-tabs">${RANK_KINDS.map(([k, label]) => `<button data-rank-tab="${k}" class="${rankTab === k ? "on" : ""}">${label}</button>`).join("")}</div>`;
  const head = (body) => page("scene-elders", "trophy", `الجولة الأولى · يوم ${roundDay()} من ${roundDays()}`, "الترتيب", "مين الكبير في البلد النهارده", tabs + body);
  if (rankTab === "scam") return head(`${prizePanel("scam")}${scammers.screen()}<button class="mini" data-go="rank">حدّث الترتيب</button>`);
  if (rankTab === "gangs") {
    return head(`<div class="list one">${gangRanks.map((g, i) => `<div class="rk-card"><b class="rk-no num">#${i + 1}</b><span class="rk-who"><b>${esc(g.name)}</b><small>الريس ${esc(g.boss || "")} · ${g.members}/${g.cap}</small></span><span class="rk-val"><b class="num">${fmt(g.respect)}</b><small>احترام</small></span></div>`).join("") || '<p class="dim">لسه مفيش شلل.</p>'}</div>`);
  }
  const rows = rankList || [];
  const option = (v, label, cur) => `<option value="${v}" ${String(cur) === String(v) ? "selected" : ""}>${label}</option>`;
  const filters = `<div class="rk-filters">
      <div class="g-tabs"><button data-rank-scope="" class="${rankBy.mine ? "" : "on"}">العالم</button><button data-rank-scope="1" class="${rankBy.mine ? "on" : ""}">${flag(me.country)} بلدك</button></div>
      <select data-rank-class aria-label="الشخصية">${option("", "كل الشخصيات", rankBy.cls)}${CLASSES.map((c) => option(c, c, rankBy.cls)).join("")}</select>
      <select data-rank-level aria-label="المستوى">${option("", "كل المستويات", rankBy.level)}${levels.map((l) => option(l.level, `مستوى ${l.level}`, rankBy.level)).join("")}</select>
      <form class="rk-search" data-rank-form><input class="text-in" data-rank-search maxlength="16" value="${esc(rankBy.search)}" placeholder="ابحث عن لاعب" aria-label="ابحث عن لاعب"><button class="mini" type="submit">دوّر</button></form></div>`;
  const top = rows.filter((r) => r.rank <= 3), rest = rows.filter((r) => r.rank > 3);
  return head(`${rankTab === "respect" ? prizePanel("respect") : ""}${filters}${top.length ? `<div class="rk-podium">${top.map((r) => rankCard(r, true)).join("")}</div>` : ""}
    <div class="rk-rest">${rest.map((r) => rankCard(r)).join("")}</div>${rows.length ? "" : '<p class="dim">مفيش حد بالمواصفات دي.</p>'}<button class="mini" data-go="rank">حدّث الترتيب</button>`);
}

// pick your portrait: your character's own, or one of the extra ones
function facePicker() {
  const choice = (key, label) => `<button class="face-choice${(me.avatar || "") === key ? " on" : ""}" data-face="${key}" aria-pressed="${(me.avatar || "") === key}"><img src="${face(me.class, me.female, key)}" alt=""><small>${label}</small></button>`;
  const mine = me.avatar?.startsWith("p/");
  return `<div class="d-panel"><h4>صورتك <small>شكل بس، الكل بيشوفها</small></h4>
    ${mine ? `<div class="own-photo"><img src="${face(me.class, me.female, me.avatar)}" alt=""><span>دي صورتك اللي رفعتها. دوس على أي صورة تحت لو عايز تشيلها.</span></div>` : ""}
    <label class="mini upload">${icon("upload")} ${mine ? "غيّر صورتك" : "ارفع صورتك"}<input type="file" accept="image/*" data-photo hidden></label>
    <div class="face-grid">${choice("", "صورة شخصيتي")}${Object.entries(FACES).filter(([k]) => k !== "legend" || placeOf(me.name) === 5).map(([k, v]) => choice(k, v)).join("")}</div></div>`;
}

// pick how your name looks to everyone. Free while testing, a store item later
function effectPicker() {
  const choice = (key, label) => `<button class="fx-choice${(me.name_effect || "") === key ? " on" : ""}" data-effect="${key}" aria-pressed="${(me.name_effect || "") === key}">${nameTag(me.name, key)}<small>${label}</small></button>`;
  return `<div class="d-panel"><h4>تأثير اسمك <small>ببلاش في فترة التجربة، ومبيزوّدش قوة</small></h4>
    <div class="fx-grid">${choice("", "من غير")}${Object.entries(EFFECTS).filter(([k]) => (k !== "crown" || placeOf(me.name) === 1) && (k !== "bandit" || placeOf(me.name, "scam") === 5)).map(([k, v]) => choice(k, v)).join("")}</div></div>`;
}

/* ---------- "how to play": the beginner's guide, in our words and our real rules. Keep in step with the server ---------- */
const GUIDE = [
  ["sparkles", "اللعبة في دقيقة", () => `<p>انت لسه نازل <b>بلد المعلّمين</b>. بتسرق علشان تكسب فلوس و<b>احترام</b>، وبتكبر مستوى ورا مستوى، والأحياء الأغنى بتفتحلك. الجولة <b>21 يوم</b>، والترتيب بالاحترام، واللي فوق في الآخر هو الكبير.</p>`],
  ["footprints", "أول 5 خطوات", () => `<ol>
      <li><b>اقرا كلام المعلّم سيد</b> في الرئيسية ونفّذ اللي بيقوله. كل جزء بيعلّمك حاجة وبيديك جايزة.</li>
      <li><b>روح السرقة</b>، واختار سرقة "فرصتك" فيها خضرا (100% يعني مضمونة)، وعلّم <b>"استخدم كل الطاقة"</b> ودوس "اسرق".</li>
      <li>لما الطاقة تخلص: <b>اقعد على القهوة أو المطعم</b>، أو استنى وهي بترجع لوحدها، أو اعمل <b>"شحن كامل"</b>.</li>
      <li><b>استلم مهام اليوم</b> من الرئيسية: 3 مهام بتتغير كل يوم لعبة، وجايزتها كوبونات وفلوس.</li>
      <li>كمّل لحد ما <b>تطلع مستوى</b>: كل مستوى بيفتح حي جديد سرقاته بتكسّب أكتر.</li></ol>`],
  ["zap", "الطاقة والشحن", () => `<p>كل سرقة بتاخد طاقة. الوقت بيرجّعلك 5 كل 3 دقايق، و<b>القهوة والمطعم</b> بيملوك على طول، بس كلهم لحد <b>${state.max_energy}</b> بس.</p>
      <p><b>"شحن كامل"</b> في صفحة السرقة بيوصلك لـ <b>${fmt(tank())}</b> بفلوس اللعبة وكوبون لكل 100 طاقة. تقدر تشحن طول ما معاك كوبونات وفلوس، ومبيزوّدش الشبع. وسعر النقطة بيكبر مع مستواك (دلوقتي ${fmt(refill.price)}$)، والسعر بيبان قبل ما تأكد.</p>
      <p>في القهوة والمطعم دوس <b>☆</b> جنب صنفك المفضل، وبعدها <b>"املا طاقتي"</b> هيطلبه كذا مرة لحد ${state.max_energy}، من غير ما تنام.</p>`],
  ["soup", "الشبع والنوم", () => `<p>كل أكلة ومشروب بيزوّد <b>الشبع</b>، وهو بينزل لوحده نقطة كل دقيقة، وفي العيادة <b>كوباية مهضّم</b> بتنزّله 50 بـ 500$ × مستواك. لو وصل 100 <b>هتنام 5 دقايق</b> ومتعرفش تعمل حاجة. اللعبة بتنبّهك قبل الطلب اللي هينيّمك.</p>`],
  ["ticket", "الكوبونات", () => `<p>كل طلب في <b>القهوة</b> بكوبون (المطعم لأ)، والشحن الكامل بكوبون لكل 100 طاقة. بتبدأ بـ <b>200</b>، وبييجي كوبون كل <b>20 دقيقة</b> لحد ${state.max_coupons}، وبتكسب كوبونات من المعلّم ومهام اليوم.</p>`],
  ["venetian-mask", "السرقة والحجز", () => `<p>جنب كل سرقة <b>"فرصتك %"</b>: الأخضر مضمون تقريبًا، والأحمر خطر. فرصتك = (دراع + عقل) ÷ القوة المطلوبة، فكل ما تنجح وتقوى الأرقام بتخضرّ.</p>
      <p>لو السرقة فشلت ممكن <b>تتحجز</b> في القسم دقايق على قد السرقة. تقدر تستنى أو تدفع <b>كفالة</b> بفلوس اللعبة (بتقل مع الوقت). وأول 3 أيام انت جديد ومبتتحجزش.</p>`],
  ["dumbbell", "التدريب", () => `<p>في التدريب 3 أماكن: <b>جيم الكابتن</b> للدراع، و<b>عم حسن المعلّم</b> للعقل، و<b>قعدة الكبار</b> للكاريزما. كل تمرين بطاقة وشوية فلوس، وبيدّي نقط أكتر من السرقة على نفس الطاقة، بس لحد ${TRAIN_CAP} نقطة في يوم اللعبة. وشخصيتك بتاخد +20% في مهارتها.</p>`],
  ["hammer", "ورشة الأسطى: السلاح والدرع", () => `<p>في الورشة ${gear.filter((g) => g.kind === "weapon").length} سلاح و${gear.filter((g) => g.kind === "armor").length} درع بفلوس اللعبة بس، وكل حاجة بتتفتح بمستوى. <b>السلاح</b> بيتزاد على قوة سرقتك فالفرصة بتعلى، و<b>الدرع</b> بيقلل مدة الحجز لحد 40%. ولما الخناقات تفتح هيبقوا قوة الضرب والدفاع.</p>
      <p>بتستخدم سلاح واحد ودرع واحد، وتقدر تبدّل بين اللي اشتريته. والعتاد بيتصفر مع الجولة الجديدة.</p>`],
  ["trending-up", "الاحترام والمستويات", () => `<p><b>الاحترام هو قيمتك في البلد</b>، وبيه الترتيب. بيتحسب من اللي معاك دلوقتي: <b>المهارات</b> (كل نقطة = 100)، و<b>الفلوس</b> (كل 100$ = 1)، و<b>المشاريع</b> (كل 20$ = 1)، و<b>كسر اللاعيبة</b> (1,000 للواحد)، و<b>الشغل الجماعي</b>. يعني ممكن ينقص لو صرفت أو اتكسرت. السلاح والدرع مبيحسبوش.</p>
      <p><b>المستوى محتاج احترام وسرقات فردية ناجحة</b>. المستوى 2 محتاج 10,000 احترام و100 سرقة، والمستوى 10 محتاج 5 مليون و1,800، و15 محتاج 32 مليون و4,000. الترقية أوتوماتيك، واللي وصلتله مبينزلش.</p>
      <p>اللعبة مراحل: فيها ${allOps.filter((o) => !o.special).length} سرقة. بتبدأ بـ 3 سرقات سهلة في الحارة، و<b>كل مستوى بيفتحلك 3 سرقات أصعب وبيكسّبوا أكتر</b>، لحد مستوى 15 "الكابو". وأكبر السرقات كمان بتستنى <b>يوم معيّن في الجولة</b> (من يوم 15 لحد يوم 55). الأحياء بتتفتح مع أول سرقة فيها: السوق السودا في 2، والميناء في 3، والأبراج في 5، والصحرا في 6.</p>
      <p>السرقة المقفولة بتبان في آخر القايمة بقفل ومستواها أو يومها، والحي المقفول بيبان رمادي. وتحت السرقة بتلاقي إيه اللي هيتفتح في المستوى الجاي.</p>`],
  ["newspaper", "يوم اللعبة والجريدة", () => `<p>يوم اللعبة <b>6 ساعات</b>، والجولة ${roundDays()} يوم لعبة. كل يوم ليه <b>خبر</b> في أول الجريدة بيغيّر اللعب: "حملة" (أصعب وبيكسّب أكتر)، و"موسم"، و"سوق نايم"، و"عفو عام"، و"قعدة حلوة" (القهوة أرخص).</p>
      <p>وفي أيام فيها <b>"صيدة النهارده"</b>: سرقة خاصة بمكسب ×2 ليوم واحد بس. وآخر 8 أيام في الجولة كل سرقة بـ +50%.</p>`],
  ["list-checks", "المعلّم ومهام اليوم", () => `<p><b>المعلّم سيد</b> بيديك حكاية على أجزاء في أول 3 مستويات: كل جزء هدف وجايزة، و"روح نفّذ" بيوديك للمكان.</p>
      <p><b>مهام اليوم</b> 3 مهام بتتغير كل يوم لعبة. جوايزها بتتضاعف: ×1 في أول تلت الجولة، و×2 في التاني، و×3 في الأخير.</p>`],
  ["users", "الشخصيات الأربعة", () => `<ul>${perks.map((p) => `<li><b>${p.class}</b> (${p.difficulty})${p.class === me.class ? " ← انت" : ""}: ${p.note}</li>`).join("")}</ul><p>والتاجر والمخلّص بيتمرّنوا كاريزما أسرع. الشخصية ثابتة طول الجولة.</p>`],
  ["swords", "الخناقة", () => `<p>في <b>القهوة والمطعم</b>: اللي بيطلب بيفضل قاعد 10 دقايق، وتقدر تتخانق معاه من <b>مستوى 3</b> بـ 25 طاقة. <b>هجومك</b> = الدراع × 2 + السلاح، و<b>دفاعك</b> = نص الدراع + الدرع. الخسران صحته بتنزل 45 لـ 70، والكسبان 10 لـ 20.</p>
      <p>لو الصحة وصلت صفر <b>تتكسر</b>: تخسر من الفلوس اللي في إيدك (10 لـ 25%، والبنك في أمان) ومن قوتك (3 لـ 5%)، واللي كسرك ياخد نصهم. وتروح المستشفى.</p>
      <p><b>الحماية:</b> الجديد 3 أيام (وتخلص لو هو اللي هاجم)، وفرق المستوى مستويين بالكتير، ومفيش خناقة جوه الشلّة، ونفس الشخص ميكسركش أكتر من 3 مرات في اليوم (والخسارة بتقل كل مرة)، وبعد المستشفى 10 دقايق. واللي ضربك يوصلك خبره ومعاك ساعة تاخد التار.</p>`],
  ["heart-pulse", "المستشفى والعيادة", () => `<p>في <b>العيادة</b>: غيار +20 صحة بـ 300$، أو علاج كامل 50$ لكل نقطة. ولو في المستشفى تخرّجك فورًا بصحة 100 (200$ لكل دقيقة فاضلة). والكاريزما بتعملك خصم لحد 35%.</p>
      <p>وتقدر تخرج من المستشفى أو الحجز بـ <b>5 رصيد</b>، مرتين في اليوم بالكتير.</p>`],
  ["users", "شغل الرجالة", () => `<p>سرقات كبيرة لأي لاعب، من صفحة السرقة. لكل سرقة عصابتين: واحدة تنفّذ <b>مرة</b> (20 طاقة) وواحدة <b>5 مرات</b> (100 طاقة). ومش كلها مفتوحة: كل سرقة محتاجة قوة، والكبيرة بتستنى مستوى ويوم معيّن في الجولة. <b>انضم</b>، وبعدين <b>اقبل</b> وادفع الطاقة، وبعدين <b>نفّذ</b>. الباقي من رجالة المعلّم.</p><p>لو نجحت تاخد نصيبك ونقطة مهارة لكل مرة، ولو فشلت بتتحجز. من غير حد في اليوم.</p>`],
  ["users", "الشلّة", () => `<p>تقدر تطلب تدخل شلّة من أي مستوى، أو تعمل شلّتك من <b>مستوى 5</b> بـ <b>10,000$</b>. أقصى عدد 15، وكل 10 كاريزما عند الريس بيزوّدوا مكان لحد 25.</p>
      <p>تابات الشلّة: <b>النقط</b> (5 لكل سرقة شلّة ناجحة و10 للمهمة، والريس أو الدراع اليمين يبدّلها بـ 500$ للنقطة في الخزنة)، و<b>الشحنة</b> (الريس يطلب بضاعة توصل بعد 4 أيام لعبة وتتوزع على الأعضاء)، وسجل مشاركة كل عضو.</p>
      <p><b>الريس</b> يقبل ويدعي ويطرد ويسحب من الخزنة ويحل الشلّة. <b>الدراع اليمين</b> (واحد بس) يقبل ويدعي. وأي عضو يتبرّع للخزنة، وكل حركة بتتسجل والأعضاء كلهم شايفينها.</p>
      <p><b>رجالة المعلّم:</b> لو العدد مش مكمّل في سرقة الشلّة، كمّل بيهم ونفّذ لوحدك: نص الفلوس ونقطة مهارة.</p>
      <p><b>سرقة الشلّة:</b> 3 أعضاء، كل واحد بـ 20 طاقة، وأي واحد منهم ينفّذ لما العدد يكمل. المكسب بيتقسم وجزء للخزنة، ولو فشلت اللي نفّذ بس بيتحجز. و<b>مهام الشلّة</b> 3 مهام كل يوم لعبة جوايزها للخزنة. ولو زميلك في الحجز تقدر تدفع كفالته من جيبك (وتاخد احترام)، أو الريس والدراع اليمين من الخزنة.</p>
      <p>لو خرجت أو اتطردت بتستنى يوم قبل ما تدخل شلّة تانية. ترتيب الشلل بمجموع احترام أعضائها. وبين الجولات الاسم والشعار بيفضلوا، والخزنة بتتصفر.</p>`],
  ["award", "الإنجازات والميداليات", () => `<p><b>جوايز آخر الجولة</b> لأول 5 بالاحترام ولأول 5 نصابين: رصيد، وكل مركز ليه ميزة مختلفة للجولة الجاية. التفاصيل في الرئيسية وفوق صفحة الترتيب.</p><p><b>الإنجازات</b> بتاخدها وانت بتلعب. و<b>الميداليات</b> بتتوزع لما الجولة تخلص: أول 3 بالاحترام، وأحسن واحد في كل شخصية وكل بلد، وملك السرقات، وأكبر خزنة. الاتنين شكل بس، مبيزوّدوش قوة. وشارة ⭐ من أبطال النهارده.</p>`],
  ["trending-up", "المسيرة", () => `<p>مربع <b>المسيرة</b> فيه سلّم المستويات الـ15: دوس على أي مستوى تشوف شروطه وهيفتحلك إيه. ومعاه المهمات والإنجازات. مفيش مستوى بياخد منك حاجة.</p>`],
  ["map", "مهمات الحارة", () => `<p>كل مستوى من 1 لـ 10 بيفتح 3 مهمات بجوايز، وفيه تحديات كبيرة على مدار الجولة بتدّي <b>رصيد</b> كمان. اللي عملته قبل كده محسوب.</p>`],
  ["store", "المشاريع", () => `<p>اشتري مشروع يجيبلك فلوس كل يوم لعبة، ولمّ الإيراد قبل ما يعدي 4 أيام. كل وحدة جديدة أغلى. والمشاريع بتتحسب في احترامك، وعدد وحداتها شرط للمستوى.</p>
      <p><b>التطوير:</b> 6 مراحل لكل مشروع (+25% دخل لكل مرحلة)، المرحلة رقم كذا بتاخد كذا يوم لعبة، وتطوير واحد في المرة. وتقدر تخلّصه على طول بالرصيد.</p>`],
  ["factory", "الورش", () => `<p>من <b>العالم السفلي</b>. كل ورشة بتنتج صنف بضاعة لوحدها لحد 8 أيام لعبة وبعدها تقف. <b>اجمع الإنتاج</b> يدخل المخزن وتدفع تشغيله، والبيع من اليوم اللي بعده.</p><p>الصيانة بتقل 1% كل يوم لعبة (لحد 50%) وبتقلل الإنتاج، وتصلّحها بفلوس. ولكل ورشة 3 مستويات (+50% لكل مستوى)، والتطوير تقدر تخلّصه فورًا بالرصيد (10 للمستوى 2 و24 للمستوى 3، وبيقل كل ما الأيام تعدي). وفلوسها بتتحسب في الاحترام.</p>`],
  ["package", "المخزن والتجارة", () => `<p>اشتري بضاعة وهي رخيصة وبيعها وهي غالية. <b>المخزن من غير حد</b>: تشتري على قد فلوسك. السعر بيتغير كل يوم لعبة، والبيع من اليوم اللي بعد الشرا. ولما <b>مركب</b> ييجي الميناء بيشتري صنف بسعر عالي، بس بياخد من كل واحد بحد أقصى <b>500,000$ × مستواه</b>، والباقي يستنى المركب الجاي. وممكن تخسر لو السعر نزل.</p>
      <p>في <b>رصيف المراكب</b> (جوه العالم السفلي) تشوف المركب اللي راسي ومواعيد الجاية، وتقدر تدفع للقبطان بفلوس اللعبة علشان تعرف المركب الجاي عايز إيه.</p>`],
  ["landmark", "البنك والاستثمار", () => `<p>الإيداع بعمولة 5% والسحب ببلاش. والاستثمار بيقفل فلوسك أيام معينة ويرجعها بمكسب: 4% في 4 أيام، و15% في 12، و35% في 24.</p>`],
  ["trophy", "الترتيب والجولة", () => `<p>الترتيب بالاحترام، وفيه تاب <b>أوائل النصابين</b> بعدد اللي كسرتهم. لما الجولة تخلص بتيجي استراحة، وبعدها جولة جديدة كل الناس بتبدأ فيها من الأول.</p>`],
  ["lightbulb", "نصايح سريعة", () => `<ul>
      <li>اقرا خبر اليوم قبل ما تسرق: في "الحملة" السرقات الصعبة ممكن تحجزك.</li>
      <li>الصيدة بتخلص مع آخر اليوم، فلو شفتها اعملها.</li>
      <li>دوس على أي رقم فوق (الطاقة، والاحترام، والكوبونات...) هيطلعلك <b>شرح أرقامك</b>.</li>
      <li>متضيّعش الكوبونات على مشروبات صغيرة لو هتعمل شحن كامل.</li></ul>`],
  ["shield-check", "قوانين البلد", () => `<ul>
      <li>حساب واحد لكل لاعب. ممنوع برامج اللعب الأوتوماتيك.</li>
      <li>لو لقيت غلطة أو ثغرة بلّغ عنها، ومتستغلهاش.</li>
      <li>فيه <b>رصيد</b> بيشتري حاجات في اللعبة، منها معلومة القبطان اللي ممكن تكسّبك أكتر، والخروج من الحجز والمستشفى. دلوقتي بييجي هدية وأكواد بس، ومفيش دفع بفلوس حقيقية.</li>
      <li>احترم الناس في الشات. التفاصيل في <a href="terms.html">شروط اللعب</a>.</li></ul>`],
];
function guideScreen() {
  return page("scene-mentor", "book-open", "دليل المبتدئين", "إزاي تلعب", "كل اللي محتاج تعرفه علشان تبدأ صح",
    `<nav class="guide-toc">${GUIDE.map(([ic, title], i) => `<a href="#g-${i}">${title}</a>`).join("")}</nav>
     ${GUIDE.map(([ic, title, body], i) => `<section class="d-panel guide-sec" id="g-${i}"><h4>${icon(ic)} ${title}</h4>${body()}</section>`).join("")}
     <button class="big" data-go="home">يلا نبدأ</button>`);
}
// a short welcome on the home page until the player opens the guide or closes it
const guideSeen = () => { try { return localStorage.getItem("capo-guide") === "1"; } catch { return true; } };
const markGuide = () => { try { localStorage.setItem("capo-guide", "1"); } catch { /* private window */ } };
const welcomeCard = () => guideSeen() ? "" : `<div class="d-panel welcome"><b>أول مرة في البلد؟</b><p>اقرا "إزاي تلعب" في دقيقتين، وهتعرف تسرق وتشحن وتكبر صح.</p>
  <div class="row"><button class="big" data-go="guide">إزاي تلعب</button><button class="mini" data-guide-close>بعدين</button></div></div>`;

/* ---------- training: three places, one per skill; more points per energy than robbing, at most 60 a game day ---------- */
let exercises = [], gymTab = "arm";
const TRAIN_CAP = 60;
const GYMS = {
  arm: ["جيم الكابتن", "dumbbell", "الدراع", "نص قوة سرقتك، وبعدين قوة ضربتك في الخناقة"],
  brain: ["عم حسن المعلّم", "brain", "العقل", "النص التاني من قوة سرقتك، والفرصة بتعلى"],
  charisma: ["قعدة الكبار", "sparkles", "الكاريزما", "لو انت ريس، بتزوّد أماكن في شلّتك"],
};
const CLASS_SKILL = { "الحرامي": "brain", "البلطجي": "arm", "التاجر": "charisma", "المخلّص": "charisma" };
const trainedToday = () => (state.train_day === roundDay() ? state.train_points : 0);
const pointsOf = (x) => x.points + (CLASS_SKILL[me.class] === x.skill ? Math.ceil(x.points * 0.2) : 0);
const SKILL_VALUE = { arm: () => state.skill_arm, brain: () => state.skill_brain, charisma: () => state.skill_charisma };
function gymScreen() {
  const [place, ic, label, what] = GYMS[gymTab], done = trainedToday(), left6 = TRAIN_CAP - done;
  const row = (x) => {
    const p = pointsOf(x), times = Math.max(0, Math.min(Math.ceil(left6 / p), Math.floor(state.energy / x.energy), Math.floor(state.cash / x.price), 50));
    const off = !left6 || state.energy < x.energy || state.cash < x.price;
    return `<div class="op-row"><button class="op" data-train="${x.id}" ${off ? "disabled" : ""}><div><b>${esc(x.name)}</b><small>${icon("zap")} ${x.energy} · ${fmt(x.price)}$ · <span class="num" style="color:var(--green)">+${p} ${label}</span>${p > x.points ? " (شخصيتك +20%)" : ""}</small></div><span class="go">تمرّن</span></button>
      ${times > 1 ? `<button class="mini times" data-train="${x.id}" data-times="${times}">×${times}</button>` : ""}</div>`;
  };
  return page("scene-gym", ic, `التدريب · شخصيتك ${me.class} (${GYMS[CLASS_SKILL[me.class]][2]} +20%)`, place, `${label}: ${what}`,
    `<div class="g-tabs">${Object.entries(GYMS).map(([k, g]) => `<button data-gym-tab="${k}" class="${gymTab === k ? "on" : ""}">${g[2]} · <span class="num">${SKILL_VALUE[k]()}</span></button>`).join("")}</div>
     <div class="d-panel"><div class="lv-row"><span>تمرين النهارده</span><div class="bar"><i style="width:${(done / TRAIN_CAP) * 100}%;--c:${left6 ? "var(--lamp)" : "var(--green)"}"></i></div><b class="num">${done}/${TRAIN_CAP}</b></div>
       <p class="dim">${left6 ? `التمرين بيدّي نقط أكتر من السرقة على نفس الطاقة، بس لحد ${TRAIN_CAP} نقطة في يوم اللعبة.` : "خلّصت تمرين النهارده. يوم اللعبة الجاي تقدر تكمّل."}</p></div>
     <div class="list">${exercises.filter((x) => x.skill === gymTab).map(row).join("")}</div>`);
}
async function train(id, times) {
  const x = exercises.find((e) => e.id === id);
  if (busy || !x) return;
  await act(async () => { const r = await api.train(id, times); state = r.state; sfx("hit"); toast(`+${r.points} ${GYMS[r.skill][2]}${r.times > 1 ? ` (×${r.times})` : ""}`); });
}

/* ---------- the master's workshop: weapons and armour for game money only ---------- */
let gear = [], owned = [], gearTab = "weapon";
const gearPower = (id) => gear.find((g) => g.id === id)?.power || 0;
const armorCut = () => Math.min(40, Math.round((gearPower(state.armor_id) * perk().gear_mult) / 5)); // jail time cut in percent, as on the server
function workshopScreen() {
  const has = (id) => owned.some((o) => o.gear_id === id);
  const inUse = (g) => (g.kind === "weapon" ? state.weapon_id : state.armor_id) === g.id;
  const list = gear.filter((g) => g.kind === gearTab).sort((a, b) => a.min_level - b.min_level || a.price - b.price);
  const w = gear.find((g) => g.id === state.weapon_id), a = gear.find((g) => g.id === state.armor_id);
  const card = (g) => {
    const locked = state.level < g.min_level, mine = has(g.id), using = inUse(g);
    const action = using ? `<span class="gear-on">${icon("check")} معاك دلوقتي</span>`
      : mine ? `<button class="mini" data-use-gear="${g.id}">استخدمه</button>`
      : locked ? `<span class="chance locked">${icon("lock")} مستوى ${g.min_level}</span>`
      : `<button class="mini buy" data-buy-gear="${g.id}" ${state.cash < g.price ? "disabled" : ""}>اشتري · ${fmt(g.price)}$</button>`;
    return `<div class="gear${using ? " on" : ""}${locked ? " locked" : ""}"><div class="gear-ic">${icon(g.kind === "weapon" ? "swords" : "shield")}</div>
      <div class="gear-txt"><b>${esc(g.name)}</b><small>${esc(g.note)}</small>
        <span class="num gear-pow">${g.kind === "weapon" ? `+${g.power} قوة سرقة وهجوم` : `+${g.power} دفاع · الحجز أقل ${Math.min(40, Math.round(g.power / 5))}%`}</span></div>
      <div class="gear-act">${action}</div></div>`;
  };
  return page("scene-workshop", "hammer", "تحت الكوبري في السوق السودا", "ورشة الأسطى", "سلاح ودرع بفلوس اللعبة بس",
    `<div class="d-panel gear-now"><div>${icon("swords")} <b>${w ? esc(w.name) : "من غير سلاح"}</b><small>قوة سرقتك ${robPower()}</small></div>
       <div>${icon("shield")} <b>${a ? esc(a.name) : "من غير درع"}</b><small>${a ? `الحجز أقل ${armorCut()}%` : "الحجز بمدته كاملة"}</small></div></div>
     <div class="g-tabs"><button data-gear-tab="weapon" class="${gearTab === "weapon" ? "on" : ""}">السلاح (${gear.filter((g) => g.kind === "weapon").length})</button><button data-gear-tab="armor" class="${gearTab === "armor" ? "on" : ""}">الدرع (${gear.filter((g) => g.kind === "armor").length})</button></div>
     <p class="dim">${gearTab === "weapon" ? "السلاح بيتزاد على قوة سرقتك، فالفرصة بتعلى. ولما الخناقات تفتح هيبقى قوة ضربتك." : "الدرع بيقلل مدة الحجز لما السرقة تفشل (لحد 40%). ولما الخناقات تفتح هيبقى دفاعك."} واحد بس في الاستخدام من كل نوع، واللي اشتريته بيفضل معاك لآخر الجولة.</p>
     <div class="gear-list">${list.map(card).join("")}</div>`);
}
async function buyGear(id) {
  const g = gear.find((x) => x.id === id);
  if (!g || !(await ask(`تشتري ${esc(g.name)}؟`, `<p>بـ <b class="num">${fmt(g.price)}$</b>، وهيبقى ${g.kind === "weapon" ? "سلاحك" : "درعك"} على طول.</p>`, "اشتري", "لأ"))) return;
  await act(async () => { state = await api.buyGear(id); owned = await api.myGear(); sfx("cash"); toast(`${g.name} بقى معاك`); });
}

/* ---------- today's tasks: three a game day, rewards x1/x2/x3 by the third of the round ---------- */
let dailyTasks = [], daily = [];
function dailyPanel() {
  if (!daily.length) return "";
  const mult = daily[0].mult, ends = daily[0].ends;
  return `<div class="d-panel daily"><h4>مهام اليوم <small>${mult > 1 ? `الجوايز ×${mult} · ` : ""}بتتغير بعد <b class="num" data-until="${ends}">${clock(left(ends))}</b></small></h4>
    ${daily.map((d) => {
      const t = dailyTasks.find((x) => x.id === d.id);
      if (!t) return "";
      const done = d.have >= t.need, reward = [t.reward_coupons && count(t.reward_coupons * mult, "كوبون", "كوبونات"), t.reward_cash && fmt(t.reward_cash * mult) + "$"].filter(Boolean).join(" · ");
      return `<div class="task${d.claimed ? " claimed" : done ? " ready" : ""}"><div class="lv-row"><span>${esc(t.title)}</span><div class="bar"><i style="width:${(d.have / t.need) * 100}%;--c:${done ? "var(--green)" : "var(--lamp)"}"></i></div><b class="num">${fmt(d.have)}/${fmt(t.need)}</b></div>
        ${d.claimed ? `<small class="dim">${icon("check")} استلمت</small>` : done ? `<button class="mini claim" data-daily="${t.id}">استلم ${reward}</button>` : `<small class="dim">الجايزة: ${reward}</small>`}</div>`;
    }).join("")}</div>`;
}
async function claimDaily(id) {
  await act(async () => {
    const r = await api.claimDaily(id);
    state = r.state;
    sfx("cash");
    toast("مهمة خلصت: " + [r.coupons && count(r.coupons, "كوبون", "كوبونات"), r.cash && fmt(r.cash) + "$"].filter(Boolean).join(" · "));
  });
}

// everyone in the round: online players first, then by respect
function playersScreen() {
  const list = [...ranks].sort((a, b) => b.online - a.online || b.respect - a.respect);
  const online = list.filter((r) => r.online).length;
  return `<section class="players"><div class="g-head"><div class="q-sign">${icon("users")}</div><div><span class="title">الجولة الأولى</span><h2>اللاعيبة</h2><div class="sub"><i class="dot on"></i> متصلين دلوقتي: <b class="num">${online}</b> من <b class="num">${list.length}</b></div></div></div>
    <p class="dim">دوس على أي لاعب تشوف ملفه.</p>
    <div class="p-grid">${list.map((r) => `<div class="p-card${r.name === me.name ? " me" : ""}" data-profile="${r.name === me.name ? "" : esc(r.name)}" role="button" tabindex="0">
      <span class="p-face"><img class="avatar" src="${face(r.class, r.female, r.avatar)}" alt=""><i class="dot${r.online ? " on" : ""}" title="${r.online ? "متصل" : "مش متصل"}"></i></span>
      <span class="p-info"><b>${flag(r.country)} ${nameTag(r.name, r.name_effect)}</b><small>${esc(r.class)} - ${r.level}${r.gang ? ` · ${esc(r.gang)}` : ""}${r.badges ? ` · <span class="badge-n" title="شارات أبطال النهارده">⭐ ${r.badges}</span>` : ""}${r.achievements ? ` · <span class="badge-n" title="إنجازات">🎖 ${r.achievements}</span>` : ""}${r.medals ? ` · <span class="badge-n" title="ميداليات الجولات">🏅 ${r.medals}</span>` : ""}</small><small>الاحترام: <span class="num">${fmt(r.respect)}</span></small></span></div>`).join("")}</div>
    <button class="mini" data-go="players">حدّث</button></section>`;
}

// after a settings change: read my player again (signed out = back to the front door)
async function reloadMe() {
  const session = await api.session();
  if (!session) { me = null; screen = "home"; return; }
  me = await api.profile(session.user.id);
  state = await api.state();
  [ranks, owned] = await Promise.all([api.leaderboard(), api.myGear()]);
  await places.refresh();
  await gang.refresh();
  await street.refresh();
  await profile.refresh();
}
const settings = createSettings({
  api, me: () => me, act: (fn) => act(fn), ask: (...a) => ask(...a), render: () => render(),
  pickers: () => facePicker() + effectPicker(), reload: () => reloadMe(),
});
let rankTab = "respect";
const scammers = createScammers({
  api, me: () => me, classes: CLASSES, levelName: (n) => levelName(n), open: (name) => profile.open(name),
});
const mod = createMod({
  api, render: () => render(), page: (...a) => page(...a), act: (fn) => act(fn), ask: (...a) => ask(...a),
});
const profile = createProfile({
  api, render: () => render(), settings, act: (fn) => act(fn), ask: (...a) => ask(...a),
  go: (to) => { screen = to; last = null; scrollTo(0, 0); render(); showScreen(); },
});

function render() {
  if (state) refreshOps(); // a new game day can bring or take away today's catch
  if (!me) root.innerHTML = authScreen();
  else if (me.isNew) root.innerHTML = createScreen();
  else if (!me.country) root.innerHTML = completeScreen();
  else {
    const asleep = left(state.asleep_until);
    const views = { home: homeScreen, rank: rankScreen, players: playersScreen, guide: guideScreen, gang: gang.screen, clinic: fights.clinicScreen, under: underScreen, more: moreScreen, path: pathScreen, street: street.screen, workshops: works.screen, workshop: workshopScreen, gym: gymScreen, ...places.screens, profile: () => profile.screen(), mod: () => mod.screen(), hara: () => careerTabs() + places.screens.hara(), badges: () => careerTabs() + places.screens.badges(), rob: robScreen, cafe: () => menuScreen("cafe"), food: () => menuScreen("food") };
    let body;
    if (roundOver() && !["home", "rank", "players", "guide", "badges", "more", "wallet", "path", "profile", "mod"].includes(screen)) body = places.roundEndScreen();
    else if (left(state.jail_until) && ["rob", "cafe", "food", "clinic", "gym", "street"].includes(screen)) body = jailScreen();
    else if (left(state.hospital_until) && ["rob", "cafe", "food", "gym", "street"].includes(screen)) body = fights.hospitalScreen();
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
  on("[data-out]", () => act(async () => { await api.signOut(); me = null; last = null; screen = "home"; keepScreen("home"); }));
  root.querySelectorAll(".famous").forEach((el) => el.addEventListener("click", () => sfx("camera", 0.7)));
  on("[data-sound]", () => { toggleSound(); sfx("join"); render(); });
  on("[data-cls]", (d) => { picked.cls = d.cls; render(); });
  on("[data-sex]", (d) => { picked.female = d.sex === "f"; render(); });
  on("[data-go]", (d) => {
    if (d.go === "profile") { keepScreen("profile"); return profile.open(); }
    if (d.missionOp) { chosen = Number(d.missionOp); filter = "all"; listOpen = false; remember(); }
    return d.quick ? rob(Number(d.quick)) : go(d.go);
  });
  on("[data-claim]", (d) => claim(Number(d.claim)));
  on("[data-daily]", (d) => claimDaily(Number(d.daily)));
  places.wire(root);
  // the balance box in the numbers works from the keyboard too
  root.querySelectorAll(".stat-wallet").forEach((el) => (el.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go("wallet"); } }));
  gang.wire(root);
  fights.wire(root);
  street.wire(root);
  works.wire(root);
  profile.wire(root);
  if (screen === "mod") mod.wire(root, (name) => profile.open(name === me.name ? null : name));
  if (screen === "rank") scammers.wire(root);
  on("[data-rank-tab]", (d) => { rankTab = d.rankTab; rankList = null; render(); act(loadRank); });
  on("[data-gear-tab]", (d) => { gearTab = d.gearTab; render(); });
  on("[data-gym-tab]", (d) => { gymTab = d.gymTab; render(); });
  on("[data-train]", (d) => train(Number(d.train), Number(d.times || 1)));
  on("[data-buy-gear]", (d) => buyGear(Number(d.buyGear)));
  on("[data-use-gear]", (d) => act(async () => { state = await api.useGear(Number(d.useGear)); sfx("join"); }));
  on("[data-guide-close]", () => { markGuide(); render(); });
  if (screen === "guide") markGuide();
  // the guide's contents jump inside the page without changing the address
  root.querySelectorAll(".guide-toc a").forEach((a) => (a.onclick = (e) => { e.preventDefault(); document.querySelector(a.getAttribute("href"))?.scrollIntoView({ block: "start", behavior: "smooth" }); }));
  const reRank = () => act(loadRanks);
  on("[data-rank-scope]", (d) => { rankBy.mine = !!d.rankScope; reRank(); });
  root.querySelectorAll("[data-rank-class]").forEach((el) => (el.onchange = () => { rankBy.cls = el.value; reRank(); }));
  root.querySelectorAll("[data-rank-level]").forEach((el) => (el.onchange = () => { rankBy.level = el.value; reRank(); }));
  root.querySelectorAll("[data-rank-search]").forEach((el) => (el.oninput = () => (rankBy.search = el.value)));
  root.querySelectorAll("[data-rank-form]").forEach((el) => (el.onsubmit = (e) => { e.preventDefault(); reRank(); }));
  on("[data-level]", (d) => { pathLevel = Number(d.level); render(); root.querySelector(".career-tabs")?.scrollIntoView({ block: "start" }); });
  on("[data-link]", (d) => location.assign(d.link));
  on("[data-soon]", (d) => toast(d.soon + ": لسه بنبنيه، قريب."));
  on("[data-filter]", (d) => { filter = d.filter; listOpen = false; last = null; render(); });
  on("[data-open]", () => { listOpen = !listOpen; render(); root.querySelector(".pick-list .on")?.scrollIntoView({ block: "nearest" }); });
  on("[data-pick]", (d) => { chosen = Number(d.pick); listOpen = false; last = null; remember(); render(); });
  const all = document.getElementById("use-all");
  if (all) all.onchange = () => { useAll = all.checked; remember(); render(); };
  on("[data-face]", (d) => act(async () => {
    const avatar = d.face || null;
    await api.setAvatar(avatar);
    if (me.avatar?.startsWith("p/")) await api.removePhotos(me.id).catch(() => {});
    me.avatar = avatar;
    await profile.refresh();
    ranks = await api.leaderboard();
    sfx("join");
  }));
  root.querySelectorAll("[data-photo]").forEach((el) => (el.onchange = async () => {
    const file = el.files[0];
    el.value = "";
    if (!file) return;
    let blob;
    try { blob = await shrinkPhoto(file); }
    catch (e) { return toast(e.message, false); }
    const url = URL.createObjectURL(blob);
    const yes = await ask("صورتك الجديدة", `<p class="own-photo"><img src="${url}" alt=""><span>الكل هيشوفها. <b>ممنوع</b> صور ناس تانيين من غير إذنهم، أو عُري، أو عنف، أو إهانة، أو أي حاجة مخالفة. اللي يخالف صورته تتشال ورفع الصور يتقفل عليه.</span></p>`, "ارفعها", "لأ");
    URL.revokeObjectURL(url);
    if (!yes) return;
    act(async () => {
      me.avatar = await api.uploadPhoto(me.id, blob);
      await profile.refresh();
      ranks = await api.leaderboard();
      sfx("join");
      toast("صورتك اتغيرت");
    });
  }));
  on("[data-effect]", (d) => act(async () => {
    const effect = d.effect || null;
    await api.setNameEffect(effect);
    me.name_effect = effect;
    await profile.refresh();
    ranks = await api.leaderboard();
    sfx("join");
  }));
  on("[data-rob]", (d) => rob(Number(d.rob), useAll));
  on("[data-order]", (d) => orderItem(Number(d.order)));
  on("[data-fav]", (d) => { setFav(d.venue, Number(d.fav)); render(); });
  on("[data-fill]", (d) => fillUp(Number(d.fill)));
  on("[data-refill]", () => fullRefill());
  on("[data-explain]", (d) => explain(d.explain));
  root.querySelectorAll("[data-explain][role=button]").forEach((el) => (el.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); explain(el.dataset.explain); } }));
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
  root.querySelectorAll("[data-clock]").forEach((el) => (el.textContent = timeNow()));
  works.tick(root);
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
intro(api.session().then(Boolean).catch(() => false)); // covers the screen while the game loads underneath
boot();
