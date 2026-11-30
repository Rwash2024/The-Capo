// The gang: find or create one, members and roles, the vault with its record, and the work done together.
// Like main.js, the screen only shows what the server says; every change is a server call.
import { esc, fmt, icon, toast, sfx, face, flag, nameTag, left, clock, suspense, fireworks } from "./ui.js";

const EMBLEMS = ["crown", "flame", "shield", "swords", "skull", "anchor", "star", "zap"];
const COLORS = { brass: "#D4A24C", blood: "#D0604B", green: "#6FBF94", blue: "#5B8DB8", purple: "#B08ED8", sand: "#C8A97E" };
const COLOR_NAMES = { brass: "دهبي", blood: "أحمر", green: "أخضر", blue: "أزرق", purple: "بنفسجي", sand: "رملي" };
const ROLES = { boss: "الريس", right: "الدراع اليمين", member: "عضو" };
const LOG = {
  create: () => "عمل الشلّة", join: () => "دخل الشلّة", leave: () => "خرج من الشلّة", kick: () => "اتطرد",
  boss: () => "بقى الريس", right: () => "بقى الدراع اليمين", member: () => "رجع عضو",
  donate: (n) => `اتبرّع بـ ${fmt(n)}$`, withdraw: (n) => `سحب ${fmt(n)}$`,
  job: (n) => `نفّذ سرقة الشلّة: +${fmt(n)}$ للخزنة`, job_fail: () => "سرقة الشلّة باظت معاه", goal: (n) => `وصلت لهدف السرقات: +${fmt(n)}$ للخزنة`,
  task: (n) => `استلم جايزة مهمة: +${fmt(n)}$ للخزنة`, invest: (n) => `بدّل نقط الشلّة بـ ${fmt(n)}$ للخزنة`, ship: (n) => `طلب شحنة (${fmt(n)} وحدة لكل واحد)`, bail_vault: (n) => `خرج من الحجز، والخزنة دفعت ${fmt(n)}$`, bail_mate: (n) => `خرج من الحجز، وزميله دفع ${fmt(n)}$`,
};
// same numbers as the server's gang work
const JOB = { name: "عربية فلوس الميناء", energy: 20, team: 3, share: 4200, vault: 1400, respect: 400, goal: 50, goalPay: 5000 };
const TASKS = { 1: "نجّحوا سرقة الشلّة 3 مرات", 2: "100 سرقة ناجحة من أعضاء الشلّة", 3: "20 طلب من القهوة أو المطعم" };
const NEED_LEVEL = 5, COST = 10000; // same as the server's create_gang()

// g: what main.js lends us (api, me, state(), setState, act, ask, page, count, render)
export function createGang(g) {
  let mine = null, list = [], work = null, center = null, last = null, tab = "info", bots = null;
  const typed = { name: "", icon: "crown", color: "brass", invite: "", donate: "", withdraw: "", points: "" };
  const S = () => g.state();
  const money = (n) => `<b class="num">${fmt(n)}$</b>`;
  const emblem = (x) => `<span class="emblem" style="--c:${COLORS[x.color] || COLORS.brass}">${icon(EMBLEMS.includes(x.icon) ? x.icon : "crown")}</span>`;
  const people = (n) => g.count(n, "عضو", "أعضاء");

  async function refresh() {
    [mine, list, work, center] = await Promise.all([g.api.myGang().catch(() => mine), g.api.gangs().catch(() => list), g.api.gangWork().catch(() => work), g.api.gangCenter().catch(() => center)]);
    if (mine?.gang) bots = await g.api.botBoard().catch(() => bots);
  }

  // something waiting for this player, for the home page
  function notice() {
    if (!mine) return "";
    const invites = mine.gang ? 0 : list.filter((x) => x.invited).length, asks = mine.gang ? (mine.asks || []).length : 0;
    if (!invites && !asks) return "";
    return `<button class="day-news catch" data-go="gang"><small>${icon("users")} الشلّة</small><b>${invites ? "جالك دعوة لشلّة" : "في ناس طالبة تدخل شلّتك"}</b></button>`;
  }

  /* ---------- without a gang ---------- */
  function gangRow(x, action) {
    return `<div class="gang-row">${emblem(x)}<div><b>${esc(x.name)}</b><small>الريس ${esc(x.boss || "")} · ${x.members}/${x.cap} · ${fmt(x.respect)} احترام</small></div><div class="gang-act">${action}</div></div>`;
  }
  function outsideScreen() {
    const wait = mine.wait_until && new Date(mine.wait_until) > Date.now();
    const invites = list.filter((x) => x.invited);
    const rows = list.map((x, i) => gangRow(x, `<span class="num gang-rank">${i + 1}</span>${x.asked
      ? `<button class="mini" data-gang-drop="${x.id}">الغي الطلب</button>`
      : `<button class="mini" data-gang-ask="${x.id}" ${wait || x.members >= x.cap ? "disabled" : ""}>${x.members >= x.cap ? "مليانة" : "اطلب تدخل"}</button>`}`)).join("");
    const why = wait ? "استنى يوم بعد ما خرجت من شلّتك" : S().level < NEED_LEVEL ? `بتتفتح في مستوى ${NEED_LEVEL}` : S().cash < COST ? `محتاج ${fmt(COST)}$ في إيدك` : "";
    return g.page("scene-gang", "users", "ايد واحدة متسقفش", "الشلّة", "انت لسه من غير شلّة",
      `${wait ? `<div class="hint">${icon("clock")} لسه خارج من شلّة. تقدر تدخل أو تعمل واحدة بعد <b class="num">${Math.ceil((new Date(mine.wait_until) - Date.now()) / 36e5)}</b> ساعة.</div>` : ""}
       ${invites.length ? `<div class="d-panel"><h4>دعوات ليك</h4>${invites.map((x) => gangRow(x, `<button class="mini claim" data-gang-yes="${x.id}" ${wait ? "disabled" : ""}>ادخل</button><button class="mini" data-gang-drop="${x.id}">لأ</button>`)).join("")}</div>` : ""}
       <div class="d-panel"><h4>شلل البلد <small>الترتيب بمجموع احترام الأعضاء</small></h4>${rows || '<p class="dim">لسه مفيش شلل. اعمل أول واحدة.</p>'}</div>
       <div class="d-panel"><h4>اعمل شلّتك <small>${fmt(COST)}$ · من مستوى ${NEED_LEVEL}</small></h4>
         <label class="field">اسم الشلّة<input data-gang-field="name" maxlength="20" value="${esc(typed.name)}" placeholder="من 3 لـ 20 حرف"></label>
         <div class="pick-grid">${EMBLEMS.map((e) => `<button data-gang-icon="${e}" class="${typed.icon === e ? "on" : ""}" aria-pressed="${typed.icon === e}" aria-label="الشعار ${e}">${emblem({ icon: e, color: typed.color })}</button>`).join("")}</div>
         <div class="pick-grid">${Object.entries(COLORS).map(([k, v]) => `<button data-gang-color="${k}" class="${typed.color === k ? "on" : ""}" aria-pressed="${typed.color === k}" aria-label="اللون ${COLOR_NAMES[k]}"><i class="swatch" style="--c:${v}"></i></button>`).join("")}</div>
         <button class="big" data-gang-create ${why ? "disabled" : ""}>${why || "اعمل الشلّة"}</button></div>`);
  }

  /* ---------- inside a gang ---------- */
  function recordLine(name) {
    const r = center?.records?.find((x) => x.name === name);
    if (!r) return "";
    return `<small>سرقات الشلّة: <span class="num">${r.jobs}/${r.of}</span>${r.of ? ` (${Math.round((r.jobs / r.of) * 100)}%)` : ""}${r.last ? ` · آخر مرة ${stamp(r.last)}` : ""}</small>`;
  }
  const stamp = (at) => new Date(at).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Cairo" });

  /* ---------- the gang itself: when it started and who runs it ---------- */
  function infoTab() {
    const boss = mine.members.find((m) => m.role === "boss");
    return `<div class="d-panel"><h4>${esc(mine.gang.name)} <small>${center?.created ? `اتعملت ${stamp(center.created)}` : ""}</small></h4>
      ${boss ? `<div class="gang-row"><span class="p-face"><img class="avatar" src="${face(boss.class, boss.female, boss.avatar)}" alt=""><i class="dot${boss.online ? " on" : ""}"></i></span>
        <div><small>الريس</small><b>${flag(boss.country)} ${nameTag(boss.name, boss.name_effect)}</b><small>${esc(boss.class)} · مستوى ${boss.level} · ${fmt(boss.respect)} احترام</small></div></div>` : ""}
      <p class="dim">نقط الشلّة: <b class="num">${fmt(center?.points || 0)}</b> · في الخزنة: ${money(mine.gang.vault)}</p></div>
      <div class="gang-exit"><button class="mini danger" data-gang-leave>سيب الشلّة</button>${mine.role === "boss" ? '<button class="mini danger" data-gang-close>حل الشلّة</button>' : ""}</div>`;
  }

  /* ---------- the shipment: smuggled goods shared out to the members ---------- */
  function shipTab() {
    if (!center) return '<p class="dim">مقدرناش نوصل للشحنة. جرّب تاني بعد شوية.</p>';
    const sh = center.shipment, arrived = sh && new Date(sh.arrives_at) <= Date.now(), small = mine.members.length < 3;
    const state = !sh ? '<p class="dim">مفيش شحنة دلوقتي.</p>'
      : !arrived ? `<p>${icon("ship")} في الطريق: <b>${esc(sh.good)}</b>، <span class="num">${sh.units}</span> وحدة لكل واحد. توصل بعد <b class="num" data-until="${sh.arrives_at}">${clock(left(sh.arrives_at))}</b>.</p>`
      : sh.taken ? `<p class="dim">${icon("check")} خدت نصيبك من آخر شحنة (${esc(sh.good)}).</p>`
      : !sh.mine ? '<p class="dim">الشحنة وصلت قبل ما تدخل الشلّة.</p>'
      : `<p>${icon("package")} وصلت: <b>${esc(sh.good)}</b>.</p><button class="big" data-ship-take>استلم نصيبك (${sh.units} وحدة)</button>`;
    return `<div class="d-panel"><h4>شحنة الشلّة <small>بضاعة مهرّبة تتوزع على الأعضاء</small></h4>${state}
      ${mine.role === "boss" ? `<button class="big alt" data-ship-ask ${small ? "disabled" : ""}>${small ? "محتاجة 3 أعضاء" : `اطلب شحنة (${center.next_units} وحدة لكل واحد)`}</button>` : ""}
      <p class="dim">الريس يطلبها، وتوصل بعد 4 أيام لعبة، ومرة واحدة في اليوم. الكمية بتكبر مع نقط الشلّة (لحد 100). ونصيبك يدخل مخزنك على قد المساحة الفاضية، وتبيعه من يوم اللعبة الجاي.</p></div>`;
  }

  /* ---------- points: what the gang gathered, and my part day by day ---------- */
  function pointsTab() {
    if (!center) return '<p class="dim">مقدرناش نوصل للنقط. جرّب تاني بعد شوية.</p>';
    const lead = mine.role !== "member";
    const rows = center.my_days.map((d) => `<div class="log-row"><span>يوم <b class="num">${d.day}</b></span><b class="num">${d.points}</b></div>`).join("");
    return `<div class="d-panel center-box"><small class="dim">نقط الشلّة</small><b class="num vault">${fmt(center.points)}</b><small class="dim">اتجمع في الجولة ${fmt(center.earned)}</small></div>
      ${lead ? `<div class="d-panel"><h4>بدّل النقط بفلوس للخزنة <small>النقطة بـ 500$</small></h4>
        <div class="row"><input class="text-in" type="number" inputmode="numeric" min="1" max="${center.points}" value="${esc(typed.points)}" data-gang-field="points" placeholder="عدد النقط" aria-label="عدد النقط"><button class="mini" data-invest-points ${center.points ? "" : "disabled"}>بدّل</button></div></div>` : ""}
      <div class="d-panel"><h4>نقطك يوم بيوم</h4>${rows || '<p class="dim">لسه ما جمعتش نقط.</p>'}
        <p class="dim">كل سرقة شلّة ناجحة بتديك 5 نقط، وكل مهمة شلّة تستلمها 10.</p></div>`;
  }

  function membersTab() {
    const boss = mine.role === "boss", lead = boss || mine.role === "right";
    const row = (m) => {
      const me = m.name === g.me().name;
      const tools = boss && !me ? `<button class="mini" data-gang-right="${esc(m.name)}" data-on="${m.role === "right" ? "" : "1"}">${m.role === "right" ? "رجّعه عضو" : "دراع يمين"}</button><button class="mini danger" data-gang-kick="${esc(m.name)}">طرد</button>` : "";
      return `<div class="gang-row${me ? " me" : ""}"><span class="p-face"><img class="avatar small" src="${face(m.class, m.female, m.avatar)}" alt=""><i class="dot${m.online ? " on" : ""}"></i></span>
        <div><b>${flag(m.country)} ${nameTag(m.name, m.name_effect)}</b><small>${ROLES[m.role]} · مستوى ${m.level} · ${fmt(m.respect)} احترام</small>${recordLine(m.name)}</div><div class="gang-act">${tools}</div></div>`;
    };
    const asks = (mine.asks || []).map((a) => `<div class="gang-row"><div><b>${esc(a.name)}</b><small>مستوى ${a.level} · ${fmt(a.respect)} احترام</small></div>
      <div class="gang-act"><button class="mini claim" data-gang-answer="${esc(a.name)}" data-yes="1">اقبل</button><button class="mini" data-gang-answer="${esc(a.name)}" data-yes="">ارفض</button></div></div>`).join("");
    return `${asks ? `<div class="d-panel"><h4>طلبات انضمام</h4>${asks}</div>` : ""}
      ${lead ? `<div class="d-panel"><h4>ادعي لاعب</h4><div class="row"><input class="text-in" data-gang-field="invite" maxlength="16" value="${esc(typed.invite)}" placeholder="اسم اللاعب" aria-label="اسم اللاعب"><button class="mini" data-gang-invite>ادعي</button></div></div>` : ""}
      <div class="d-panel"><h4>الأعضاء <small class="num">${mine.members.length}/${mine.gang.cap}</small></h4>${mine.members.map(row).join("")}
        <p class="dim">أقصى عدد 15، وكل 10 كاريزما عند الريس مكان زيادة لحد 25.</p></div>
`;
  }
  function vaultTab() {
    const field = (key, label, max) => `<label class="field">${label}<input type="number" inputmode="numeric" min="1" max="${max}" value="${esc(typed[key])}" data-gang-field="${key}" placeholder="المبلغ"></label>`;
    const when = (at) => new Date(at).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Cairo" });
    return `<div class="d-panel center-box"><small class="dim">في الخزنة</small><b class="num vault">${fmt(mine.gang.vault)}$</b></div>
      <div class="d-panel"><h4>تبرّع <small>من الفلوس اللي في إيدك</small></h4>${field("donate", "المبلغ", S().cash)}<button class="big" data-gang-donate>اتبرّع</button></div>
      ${mine.role === "boss" ? `<div class="d-panel"><h4>سحب <small>للريس بس، وكل الأعضاء بيشوفوه</small></h4>${field("withdraw", "المبلغ", mine.gang.vault)}<button class="big alt" data-gang-withdraw ${mine.gang.vault ? "" : "disabled"}>اسحب</button></div>` : ""}
      <div class="d-panel"><h4>سجل الشلّة <small>آخر 30 حركة · بتوقيت القاهرة</small></h4>${mine.log.map((l) => `<div class="log-row"><span><b>${esc(l.name || (l.action === "goal" ? "الشلّة" : "لاعب اتمسح"))}</b> ${(LOG[l.action] || (() => l.action))(l.amount)}</span><small class="num">${when(l.at)}</small></div>`).join("")}
        <p class="dim">الخزنة بتتصفر مع كل جولة جديدة. الاسم والشعار بيفضلوا.</p></div>`;
  }
  /* ---------- the work done together ---------- */
  function workTab() {
    if (!work) return '<p class="dim">مقدرناش نوصل لشغل الشلّة. جرّب تاني بعد شوية.</p>';
    const full = work.seats.length >= JOB.team, small = mine.members.length < JOB.team;
    const action = small ? '<p class="dim">محتاجين 3 أعضاء على الأقل. ادعوا ناس من تاب الأعضاء.</p>'
      : work.joined ? `${full ? `<button class="big" data-job-run>نفّذ السرقة · فرصتكم ${work.chance}%</button>` : '<button class="big" disabled>مستنيين الباقي…</button>'}<button class="mini" data-job-leave>انسحب (طاقتك بترجع)</button>`
      : full ? '<p class="dim">العدد كمل. مستنيين حد منهم ينفّذ.</p>'
      : `<button class="big" data-job-join ${S().energy < JOB.energy ? "disabled" : ""}>${S().energy < JOB.energy ? "الطاقة مش كفاية" : `ادخل معاهم · ${JOB.energy} طاقة`}</button>`;
    const b = bots?.gang, botWhy = !b ? "" : bots.left < 1 ? "خلصوا النهارده. استنى يوم اللعبة الجاي" : S().energy < JOB.energy ? "الطاقة مش كفاية" : "";
    const botAction = !b?.strong || work.joined ? "" : `<button class="refill" data-job-bots ${botWhy ? "disabled" : ""}>${icon("users")}<span><b>كمّل برجالة المعلّم</b>
      <small>${botWhy || `فرصتك ${b.chance}% · نصيبك ${fmt(JOB.share / 2)}$ و100 احترام، و${fmt(JOB.vault / 2)}$ للخزنة · باقي ${bots.left} من 5`}</small></span></button>`;
    const seats = Array.from({ length: JOB.team }, (_, i) => work.seats[i]
      ? `<div class="seat in">${icon("check")} ${esc(work.seats[i])}</div>` : '<div class="seat">مستني…</div>').join("");
    const res = !last ? "" : `<div class="res" style="--c:${last.success ? "var(--green)" : "var(--blood)"}"><span class="line">${last.success ? "الشلّة عملتها!" : "العملية باظت"}</span>
      <div class="gains">${last.success ? `<span>نصيبك <b class="num">+${fmt(last.share)}$</b></span><span>للخزنة <b class="num">+${fmt(last.vault)}$</b></span><span>احترام <b class="num">+${last.respect ?? JOB.respect}</b></span>`
        : `<span>${last.jail_minutes ? `اتحجزت <b class="num">${last.jail_minutes}</b> دقيقة` : "من غير حجز"}</span>`}</div></div>`;
    const jailed = work.jailed.map((j) => `<div class="gang-row"><div><b>${esc(j.name)}</b><small>كفالته ${fmt(j.cost)}$ · فاضله <b class="num" data-until="${j.until}">${clock(left(j.until))}</b></small></div>
      <div class="gang-act"><button class="mini claim" data-bail-mate="${esc(j.name)}" data-cost="${j.cost}" ${S().cash < j.cost ? "disabled" : ""}>من جيبي</button>${mine.role !== "member"
        ? `<button class="mini" data-bail-mate="${esc(j.name)}" data-cost="${j.cost}" data-vault="1" ${mine.gang.vault < j.cost ? "disabled" : ""}>من الخزنة</button>` : ""}</div></div>`).join("");
    const done = work.wins % JOB.goal;
    const task = (t) => `<div class="task${t.claimed ? " claimed" : ""}"><div class="lv-row"><span>${TASKS[t.id]}</span><div class="bar"><i style="width:${(t.have / t.need) * 100}%;--c:${t.have >= t.need ? "var(--green)" : "var(--lamp)"}"></i></div><b class="num">${t.have}/${t.need}</b></div>
      <div class="task-foot"><small class="dim">${fmt(t.pay)}$ للخزنة</small>${t.claimed ? `<small class="dim">${icon("check")} اتاخدت</small>` : t.have >= t.need && !small ? `<button class="mini claim" data-gang-claim="${t.id}">استلم</button>` : ""}</div></div>`;
    return `${jailed ? `<div class="d-panel"><h4>زمايلك في الحجز <small>اللي يدفع من جيبه ياخد 100 احترام (5 مرات في يوم اللعبة)</small></h4>${jailed}</div>` : ""}
      <div class="d-panel"><h4>سرقة الشلّة <small>${JOB.name}</small></h4>
        <p class="dim">3 أعضاء، كل واحد بـ ${JOB.energy} طاقة. نصيب كل واحد ${fmt(JOB.share)}$ و${JOB.respect} احترام، و${fmt(JOB.vault)}$ للخزنة. الفرصة من قوة سرقة التلاتة، ولو فشلت اللي نفّذ بس بيتحجز.</p>
        <div class="seats">${seats}</div>${action}${botAction}${res}
        <div class="lv-row"><span>هدف الشلّة</span><div class="bar"><i style="width:${(done / JOB.goal) * 100}%;--c:var(--green)"></i></div><b class="num">${done}/${JOB.goal}</b></div>
        <small class="dim">كل ${JOB.goal} سرقة ناجحة = ${fmt(JOB.goalPay)}$ زيادة للخزنة.</small></div>
      <div class="d-panel daily"><h4>مهام الشلّة <small>بتتغير بعد <b class="num" data-until="${work.ends}">${clock(left(work.ends))}</b></small></h4>${work.tasks.map(task).join("")}
        ${small ? '<small class="dim">الجوايز بتتاخد لما تبقوا 3 أعضاء على الأقل.</small>' : ""}</div>`;
  }

  function insideScreen() {
    const rank = list.findIndex((x) => x.id === mine.gang.id) + 1;
    const total = mine.members.reduce((a, m) => a + m.respect, 0);
    return g.page("scene-gang", mine.gang.icon, `انت ${ROLES[mine.role]}`, esc(mine.gang.name),
      `${people(mine.members.length)} · ${fmt(total)} احترام${rank ? ` · الترتيب <b class="num">${rank}</b>` : ""}`,
      `<div class="g-tabs"><button data-gang-tab="info" class="${tab === "info" ? "on" : ""}">الشلّة</button><button data-gang-tab="work" class="${tab === "work" ? "on" : ""}">الشغل${work?.jailed.length ? ` (${work.jailed.length} محجوز)` : ""}</button><button data-gang-tab="members" class="${tab === "members" ? "on" : ""}">الأعضاء${(mine.asks || []).length ? ` (${mine.asks.length} طلب)` : ""}</button><button data-gang-tab="vault" class="${tab === "vault" ? "on" : ""}">الخزنة · <span class="num">${fmt(mine.gang.vault)}$</span></button><button data-gang-tab="ship" class="${tab === "ship" ? "on" : ""}">الشحنة</button><button data-gang-tab="points" class="${tab === "points" ? "on" : ""}">النقط</button><button data-gang-tab="ranks" class="${tab === "ranks" ? "on" : ""}">ترتيب الشلل</button></div>
       ${tab === "info" ? infoTab() : tab === "work" ? workTab() : tab === "ship" ? shipTab() : tab === "points" ? pointsTab() : tab === "vault" ? vaultTab() : tab === "ranks" ? `<div class="d-panel">${list.map((x, i) => gangRow(x, `<span class="num gang-rank">${i + 1}</span>`)).join("")}</div>` : membersTab()}`);
  }

  const screen = () => (!mine ? g.page("scene-gang", "users", "الشلّة", "الشلّة", "", '<p class="dim">مقدرناش نوصل للشلّة. جرّب تاني بعد شوية.</p><button class="mini" data-go="gang">حدّث</button>') : mine.gang ? insideScreen() : outsideScreen());

  /* ---------- clicks ---------- */
  const run = (fn, done) => g.act(async () => { await fn(); if (done) toast(done); await refresh(); });
  const confirm = async (title, text, yes, fn, done) => { if (await g.ask(title, `<p>${text}</p>`, yes, "لأ")) run(fn, done); };

  function wire(root) {
    const on = (sel, fn) => root.querySelectorAll(sel).forEach((el) => (el.onclick = () => fn(el.dataset)));
    root.querySelectorAll("[data-gang-field]").forEach((el) => (el.oninput = () => (typed[el.dataset.gangField] = el.value)));
    on("[data-gang-tab]", (d) => { tab = d.gangTab; g.render(); });
    on("[data-gang-icon]", (d) => { typed.icon = d.gangIcon; g.render(); });
    on("[data-gang-color]", (d) => { typed.color = d.gangColor; g.render(); });
    on("[data-gang-ask]", (d) => run(() => g.api.askGang(Number(d.gangAsk)), "طلبك وصل للريس"));
    on("[data-gang-drop]", (d) => run(() => g.api.dropRequest(Number(d.gangDrop))));
    on("[data-gang-yes]", (d) => run(async () => { await g.api.acceptInvite(Number(d.gangYes)); tab = "members"; sfx("join"); }, "نورت الشلّة"));
    on("[data-gang-create]", () => {
      const name = typed.name.trim();
      if (name.length < 3) return toast("اكتب اسم الشلّة (3 حروف على الأقل).", false);
      confirm(`تعمل شلّة "${esc(name)}"؟`, `هتدفع ${money(COST)} من اللي في إيدك، وهتبقى الريس.`, "اعملها",
        async () => { g.setState(await g.api.createGang(name, typed.icon, typed.color)); typed.name = ""; tab = "members"; sfx("intro"); }, "شلّتك اتعملت");
    });
    on("[data-gang-invite]", () => {
      const name = typed.invite.trim();
      if (!name) return toast("اكتب اسم اللاعب.", false);
      run(async () => { await g.api.inviteToGang(name); typed.invite = ""; }, "الدعوة اتبعتت");
    });
    on("[data-gang-answer]", (d) => run(() => g.api.answerAsk(d.gangAnswer, !!d.yes), d.yes ? "دخل الشلّة" : "رفضت الطلب"));
    on("[data-gang-right]", (d) => run(() => g.api.setRightHand(d.gangRight, !!d.on)));
    on("[data-gang-kick]", (d) => confirm(`تطرد ${esc(d.gangKick)}؟`, "مش هيقدر يدخل شلّة تانية لمدة يوم.", "اطرد", () => g.api.kickMember(d.gangKick), "اتطرد"));
    on("[data-gang-leave]", () => {
      const boss = mine.role === "boss", alone = mine.members.length === 1;
      confirm("تسيب الشلّة؟", `مش هتقدر تدخل أو تعمل شلّة لمدة يوم.${alone ? " وانت آخر واحد، فالشلّة هتتقفل." : boss ? " والرياسة هتروح للدراع اليمين، ولو مفيش فلأقدم عضو." : " واللي اتبرّعت بيه بيفضل في الخزنة."}`, "سيبها", () => g.api.leaveGang(), "خرجت من الشلّة");
    });
    on("[data-gang-close]", () => confirm("تحل الشلّة؟", "الشلّة هتتمسح وكل الأعضاء هيخرجوا، ومفيش رجوع.", "حلّها", () => g.api.closeGang(), "الشلّة اتحلت"));
    const move = (sign) => {
      const key = sign > 0 ? "donate" : "withdraw", n = Math.floor(Number(typed[key]));
      if (!(n > 0)) return toast("اكتب المبلغ.", false);
      const go = async () => { g.setState(await g.api.gangMoney(sign * n)); typed[key] = ""; sfx("cash"); };
      if (sign > 0) confirm("تبرّع للخزنة؟", `${money(n)} هتخرج من إيدك، ومترجعلكش.`, "اتبرّع", go, "تبرّعك وصل");
      else confirm("تسحب من الخزنة؟", `${money(n)} هتيجي في إيدك، وكل الأعضاء هيشوفوها في السجل.`, "اسحب", go, "سحبت من الخزنة");
    };
    on("[data-job-join]", () => run(async () => { last = null; g.setState(await g.api.joinGangJob()); sfx("join"); }, "دخلت في السرقة"));
    on("[data-job-leave]", () => run(async () => { g.setState(await g.api.leaveGangJob()); }, "انسحبت، وطاقتك رجعت"));
    on("[data-job-run]", () => run(async () => {
      let r;
      await suspense(JOB.name, work.chance, async () => { r = await g.api.runGangJob(); });
      g.setState(r.state);
      last = r;
      if (r.success) { sfx("cash"); fireworks(); toast(`الشلّة كسبت: نصيبك +${fmt(r.share)}$`); }
      else { sfx(r.jail_minutes ? "jail-door" : "hit"); toast("سرقة الشلّة فشلت", false); }
    }));
    on("[data-job-bots]", () => run(async () => {
      let r;
      await suspense(JOB.name, bots.gang.chance, async () => { r = await g.api.gangBots(); });
      g.setState(r.state);
      last = r;
      if (r.success) { sfx("cash"); fireworks(); toast(`كسبت: نصيبك +${fmt(r.share)}$`); }
      else { sfx(r.jail_minutes ? "jail-door" : "hit"); toast("سرقة الشلّة فشلت", false); }
    }));
    on("[data-bail-mate]", (d) => {
      const vault = !!d.vault;
      confirm(`تدفع كفالة ${esc(d.bailMate)}؟`, `${money(Number(d.cost))} من ${vault ? "خزنة الشلّة" : "جيبك"}. السعر بيقل كل ما الوقت يعدي.`, "ادفع",
        async () => { const r = await g.api.payMateBail(d.bailMate, vault); g.setState(r.state); sfx("cash"); toast(r.respect ? `خرج من الحجز · +${r.respect} احترام ليك` : "خرج من الحجز"); });
    });
    on("[data-gang-claim]", (d) => run(async () => { const r = await g.api.claimGangTask(Number(d.gangClaim)); sfx("cash"); toast(`+${fmt(r.amount)}$ للخزنة`); }));
    on("[data-invest-points]", () => {
      const n = Math.floor(Number(typed.points));
      if (!(n > 0)) return toast("اكتب عدد النقط.", false);
      confirm("تبدّل النقط؟", `${n} نقطة بـ ${money(n * 500)} للخزنة.`, "بدّل", async () => { await g.api.investPoints(n); typed.points = ""; sfx("cash"); }, "الفلوس دخلت الخزنة");
    });
    on("[data-ship-ask]", () => confirm("تطلب شحنة؟", "هتوصل بعد 4 أيام لعبة وتتوزع على الأعضاء.", "اطلب", () => g.api.askShipment(), "الشحنة في الطريق"));
    on("[data-ship-take]", () => run(async () => { const r = await g.api.takeShipment(); sfx("join"); toast(`دخل مخزنك ${r.units} ${r.good}`); }));
    on("[data-gang-donate]", () => move(1));
    on("[data-gang-withdraw]", () => move(-1));
  }

  return { refresh, notice, screen, wire };
}
