// "الإعدادات", a tab inside my profile: account, look, preferences and records. Every change is a server call.
import { esc, fmt, icon, toast, sfx, soundEnabled, toggleSound, COUNTRIES } from "./ui.js";

// less motion, remembered on this device
const calm = () => { try { return localStorage.getItem("capo-calm") === "1"; } catch { return false; } };
const applyCalm = (on) => document.body.classList.toggle("calm", on);
applyCalm(calm());

const WHY = [["robbery", "سرقة"], ["order", "طلب"], ["fill_up", "املا طاقتي"], ["full_refill", "شحن كامل"], ["bail", "كفالة"], ["digestive", "مهضّم"], ["store_refund", "رجّعنا توسيع المخزن"], ["workshop", "ورشة"], ["workshop_run", "تشغيل ورشة"], ["workshop_repair", "صيانة ورشة"], ["workshop_up", "تطوير ورشة"], ["mission", "جايزة المعلّم"], ["daily", "مهمة اليوم"],
  ["hara", "مهمة الحارة"], ["gear", "عتاد من الورشة"], ["train", "تمرين"], ["project", "مشروع"], ["income", "إيراد المشاريع"], ["buy_goods", "شرا بضاعة"], ["sell_goods", "بيع بضاعة"],
  ["invest_return", "رجوع استثمار"], ["invest", "استثمار"], ["bank", "البنك"], ["start", "بداية الجولة"],
  ["gang_create", "إنشاء شلّة"], ["gang_donate", "إيداع في خزنة الشلّة"], ["gang_withdraw", "سحب من خزنة الشلّة"], ["gang_job", "سرقة الشلّة"], ["street_job", "سرقة جماعية"],
  ["mate_bail", "كفالة زميل"], ["captain_tip", "معلومة القبطان"], ["upgrade", "تطوير"], ["fight_won", "كسبت خناقة"], ["fight_lost", "خسرت خناقة"], ["bot_fight", "خناقة"], ["clinic", "العيادة"]];
const why = (reason) => (WHY.find(([k]) => reason === k || reason.startsWith(k + ":")) || [0, reason])[1];

// g: api, me(), act, ask, render, pickers(), reload() = read my player again
export function createSettings(g) {
  let tab = "account", email = "", age = "", log = null;
  const typed = {};

  async function load(mine) {
    age = mine?.age ?? "";
    email = (await g.api.session().catch(() => null))?.user?.email || "";
    log = null;
    Object.keys(typed).forEach((k) => delete typed[k]);
  }

  const value = (k, fallback) => esc(typed[k] ?? fallback ?? "");
  function account() {
    const me = g.me();
    return `<div class="d-panel"><h4>الحساب</h4>
        <p class="dim">الإيميل (محدش بيشوفه): <b dir="ltr">${esc(email)}</b><br>الدخول بجوجل أو بلينك على الإيميل، فمفيش كلمة سر.</p>
        <label class="field">اسمك في البلد <small>مرة واحدة في الجولة</small><input data-set="name" maxlength="16" value="${value("name", me.name)}"></label>
        <button class="mini" data-rename>غيّر الاسم</button></div>
      <div class="d-panel"><h4>بياناتك</h4>
        <label class="field">النوع<select data-set="sex"><option value="m" ${(typed.sex ?? (me.female ? "f" : "m")) === "m" ? "selected" : ""}>راجل</option><option value="f" ${(typed.sex ?? (me.female ? "f" : "m")) === "f" ? "selected" : ""}>ست</option></select></label>
        <label class="field">السن <small>مبيظهرش لحد</small><input data-set="age" type="number" inputmode="numeric" min="16" max="99" value="${value("age", age)}"></label>
        <label class="field">الدولة<select data-set="country">${Object.entries(COUNTRIES).map(([k, v]) => `<option value="${k}" ${(typed.country ?? me.country) === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
        <button class="big" data-save-account>حفظ</button></div>
      <div class="d-panel"><h4>إعادة ضبط الحساب</h4><p class="dim">تبدأ الجولة من الأول: الفلوس، والبنك، والمستوى، والمهارات، والعتاد، والمشاريع وتطويرها، والبضاعة، والمهمات، ومكانك في أي سرقة جماعية مستنية. الإنجازات والميداليات والرصيد والشلّة بتفضل. <b>مرة واحدة في الجولة، ومينفعش ترجع فيها.</b></p>
        <button class="big alt danger" data-reset>إعادة ضبط الحساب</button></div>
      <div class="d-panel"><h4>الخروج من كل الأجهزة</h4><p class="dim">لو دخلت من جهاز مش بتاعك. هتحتاج تدخل تاني هنا كمان.</p><button class="mini" data-out-all>${icon("log-out")} اخرج من كل الأجهزة</button></div>`;
  }
  const look = () => `<div class="d-panel"><h4>نبذة عنك <small>الكل بيشوفها في ملفك، 160 حرف ومن غير لينكات</small></h4>
      <textarea data-set="bio" maxlength="160" rows="3">${value("bio", g.me().bio)}</textarea><button class="mini" data-save-bio>احفظ النبذة</button></div>${g.pickers()}`;
  const toggle = (key, label, note, on) => `<label class="switch"><span><b>${label}</b><small>${note}</small></span><input type="checkbox" data-pref="${key}" ${on ? "checked" : ""}></label>`;
  const prefs = () => `<div class="d-panel"><h4>التفضيلات</h4>
      ${toggle("sound", "الصوت", "على الجهاز ده", soundEnabled())}
      ${toggle("calm", "حركة أقل", "يقلل الأنيميشن على الجهاز ده", calm())}
      ${toggle("hide", "زيارة من غير ما أبان", "لما تفتح ملف حد، متظهرش في سجل زواره", g.me().hide_visits)}</div>`;
  function records() {
    if (!log) return '<p class="dim">بنجيب السجل…</p>';
    return `<div class="d-panel"><h4>سجل فلوسك <small>آخر ${log.length} حركة، انت بس اللي بتشوفها</small></h4>
      ${log.length ? log.map((r) => `<div class="money-row"><span>${esc(why(r.reason))}</span><b class="num ${r.amount < 0 ? "minus" : "plus"}" dir="ltr">${r.amount < 0 ? "" : "+"}${fmt(r.amount)}$</b><small class="num">${new Date(r.created_at).toLocaleString("en-GB", { timeZone: "Africa/Cairo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</small></div>`).join("") : '<p class="dim">لسه مفيش.</p>'}</div>`;
  }

  const TABS = [["account", "الحساب"], ["look", "شكلي"], ["prefs", "التفضيلات"], ["records", "السجل"]];
  const screen = () => `<div class="g-tabs sub">${TABS.map(([k, v]) => `<button data-set-tab="${k}" class="${tab === k ? "on" : ""}">${v}</button>`).join("")}</div>
    ${{ account, look, prefs, records }[tab]()}`;

  function wire(root) {
    const on = (sel, fn) => root.querySelectorAll(sel).forEach((el) => (el.onclick = () => fn(el.dataset)));
    root.querySelectorAll("[data-set]").forEach((el) => (el.oninput = el.onchange = () => (typed[el.dataset.set] = el.value)));
    on("[data-set-tab]", async (d) => {
      tab = d.setTab;
      g.render();
      if (tab === "records") { log = await g.api.moneyLog().catch(() => []); g.render(); }
    });
    const me = g.me();
    on("[data-rename]", async () => {
      const name = (typed.name ?? me.name).trim();
      if (!(await g.ask("تغيير الاسم", `<p>اسمك هيبقى <b>${esc(name)}</b>. تقدر تغيره مرة واحدة بس في الجولة.</p>`, "غيّر", "لأ"))) return;
      g.act(async () => { await g.api.rename(name); delete typed.name; await g.reload(); sfx("join"); toast("اسمك اتغير"); });
    });
    on("[data-save-account]", () => {
      const female = (typed.sex ?? (me.female ? "f" : "m")) === "f", years = Number(typed.age ?? age), country = typed.country ?? me.country;
      g.act(async () => { await g.api.updateAccount(female, years, country); age = years; await g.reload(); toast("اتحفظ"); });
    });
    on("[data-save-bio]", () => g.act(async () => { await g.api.setBio(typed.bio ?? me.bio ?? ""); delete typed.bio; await g.reload(); toast("النبذة اتحفظت"); }));
    on("[data-reset]", async () => {
      if (!(await g.ask("إعادة ضبط الحساب", "<p>هتمسح كل تقدمك في الجولة دي وتبدأ من الأول. <b>مينفعش ترجع فيها.</b></p>", "أيوه امسح وابدأ", "لأ"))) return;
      g.act(async () => { await g.api.resetAccount(); await g.reload(); toast("بدأت من الأول"); });
    });
    on("[data-out-all]", async () => {
      if (!(await g.ask("الخروج من كل الأجهزة", "<p>هتخرج من كل جهاز داخل بحسابك، ومنهم ده.</p>", "اخرج", "لأ"))) return;
      g.act(async () => { await g.api.signOutAll(); await g.reload(); });
    });
    root.querySelectorAll("[data-pref]").forEach((el) => (el.onchange = () => {
      const k = el.dataset.pref;
      if (k === "sound") { toggleSound(); sfx("join"); g.render(); }
      else if (k === "calm") { try { localStorage.setItem("capo-calm", el.checked ? "1" : ""); } catch { /* private window */ } applyCalm(el.checked); }
      else g.act(async () => { await g.api.setHideVisits(el.checked); await g.reload(); });
    }));
  }

  return { load, screen, wire };
}
