// The profile page: mine from the "ملفي" button, anyone else's by tapping their card. Shows what the server says.
import { esc, fmt, icon, face, flag, nameTag, toast } from "./ui.js";

// g: api, render(), go(screen), settings = the settings tab of my own profile, act, ask
export function createProfile(g) {
  let who = null, data = null, tab = "card";

  async function load() {
    try { data = await g.api.profileOf(who); }
    catch (e) { toast(e.message, false); data = null; }
    if (data?.own) await g.settings.load(data.mine);
  }
  // name = null for my own
  async function open(name = null) {
    who = name; tab = "card"; data = null;
    g.go("profile");
    await load();
    g.render();
  }

  const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Cairo" });
  const when = (iso) => new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Cairo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const table = (rows) => `<dl class="pr-table">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${v}</dd></div>`).join("")}</dl>`;
  const medalIcon = (m) => ((m.kind === "overall" || m.kind === "scam") && ["🥇", "🥈", "🥉"][m.rank - 1]) || "🏅";

  function card(p) {
    const rows = [["الاحترام", fmt(p.respect)], ["رقم اللاعب", p.no], ["المستوى", `${p.level} · ${esc(p.level_name || "")}`], ["الترتيب", `${p.rank} من ${p.players}`],
      ["آخر دخول", p.online ? "متصل دلوقتي" : when(p.last_seen)], ["مسجّل من", day(p.registered)], ["النوع", p.female ? "ست" : "راجل"], ["زوار الملف", fmt(p.visits)]];
    if (p.mine?.age) rows.push(["سنك (مبيظهرش لحد)", p.mine.age]);
    return `<div class="d-panel">${table(rows)}</div>
      <div class="d-panel"><h4>الإنجازات <small class="num">${p.achievements.length}</small></h4>
        ${p.achievements.length ? `<div class="pr-chips">${p.achievements.map((a) => `<span>🎖 ${esc(a)}</span>`).join("")}</div>` : '<p class="dim">لسه مفيش إنجازات.</p>'}</div>
      <div class="d-panel"><h4>الميداليات والشارات</h4>
        <div class="pr-chips">${p.medals.map((m) => `<span>${medalIcon(m)} ${esc(m.title)} · جولة ${m.round_no}</span>`).join("")}${p.heroes ? `<span>⭐ أبطال النهارده ×${p.heroes}</span>` : ""}</div>
        ${p.medals.length || p.heroes ? "" : '<p class="dim">لسه. الميداليات بتتوزع في آخر الجولة.</p>'}</div>`;
  }
  function stats(p) {
    const rows = [["سرقات ناجحة", fmt(p.wins)], ["سرقات فاشلة", fmt(p.fails)], ["كسب من السرقة", fmt(p.earned) + "$"], ["كسر لاعيبة", fmt(p.breaks || 0)], ["المشاريع", fmt(p.projects)]];
    if (p.mine) rows.unshift(["دراع", p.mine.arm], ["عقل", p.mine.brain], ["كاريزما", p.mine.charisma], ["الفلوس في إيدك", fmt(p.mine.cash) + "$"], ["في البنك", fmt(p.mine.bank) + "$"]);
    return `<div class="d-panel">${table(rows)}</div>${p.mine ? '<p class="dim">المهارات والفلوس انت بس اللي بتشوفها.</p>' : ""}`;
  }
  const visitors = (p) => `<div class="d-panel"><h4>آخر اللي زاروا ملفك</h4>${p.mine.visitors.length ? p.mine.visitors.map((v) => `<button class="pr-visit" data-profile="${esc(v.name)}"><img class="avatar small" src="${face(v.class, v.female, v.avatar)}" alt=""><b>${esc(v.name)}</b><small class="num">${when(v.at)}</small></button>`).join("") : '<p class="dim">لسه محدش.</p>'}</div>`;

  function screen() {
    if (!data) return '<p class="dim">بنفتح الملف…</p>';
    const p = data, tabs = [["card", p.own ? "ملفي" : "الملف"], ["stats", p.own ? "إحصائياتي" : "الإحصائيات"]];
    if (p.own) tabs.push(["visitors", "سجل الزوار"], ["settings", "الإعدادات"]);
    return `<section class="profile">
      <div class="pr-head"><span class="p-face"><img class="avatar big-face" src="${face(p.class, p.female, p.avatar)}" alt=""><i class="dot${p.online ? " on" : ""}"></i></span>
        <div class="pr-name"><h2>${flag(p.country)} ${nameTag(p.name, p.name_effect)}</h2><span>${esc(p.class)} · ${p.level} ${esc(p.level_name || "")}</span><small>${p.online ? "متصل دلوقتي" : "آخر دخول " + when(p.last_seen)}</small></div>
        <b class="pr-rank num" title="الترتيب">#${p.rank}</b></div>
      ${!p.own && p.avatar?.startsWith("p/") ? `<button class="mini report" data-report="${esc(p.name)}">${icon("flag")} بلّغ عن الصورة</button>` : ""}
      ${p.bio ? `<p class="pr-bio">${esc(p.bio)}</p>` : ""}
      <div class="g-tabs">${tabs.map(([k, v]) => `<button data-pr-tab="${k}" class="${tab === k ? "on" : ""}">${v}</button>`).join("")}</div>
      ${tab === "stats" ? stats(p) : tab === "visitors" ? visitors(p) : tab === "settings" ? g.settings.screen() : card(p)}
      ${p.own ? "" : `<button class="mini" data-go="players">${icon("arrow-right")} رجوع للاعيبة</button>`}</section>`;
  }
  function wire(root) {
    root.querySelectorAll("[data-report]").forEach((el) => (el.onclick = async () => {
      const name = el.dataset.report;
      if (!(await g.ask("تبليغ عن صورة", "<p>بلّغ بس لو الصورة فيها حاجة مخالفة: عُري، أو عنف، أو إهانة، أو صورة حد من غير إذنه.</p>", "بلّغ", "لأ"))) return;
      g.act(async () => { await g.api.reportPhoto(name); toast("وصلنا البلاغ"); data = await g.api.profileOf(name); });
    }));
    if (tab === "settings" && data?.own) g.settings.wire(root);
    root.querySelectorAll("[data-pr-tab]").forEach((el) => (el.onclick = () => { tab = el.dataset.prTab; g.render(); }));
    root.querySelectorAll("[data-profile]").forEach((el) => (el.onclick = () => open(el.dataset.profile || null)));
  }
  // after a portrait or effect change
  async function refresh() { if (data?.own) data = await g.api.profileOf(null).catch(() => data); }

  return { open, screen, wire, refresh };
}
