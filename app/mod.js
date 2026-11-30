// "الإشراف": for moderators only. Reports and uploaded pictures; every button is a server call the server checks.
import { esc, icon, face, toast } from "./ui.js";

const DID = { remove: "شال صورة", ban: "شال صورة وقفل الرفع", keep: "ساب الصورة", unban: "فتح الرفع", mod_add: "عيّن مشرف", mod_remove: "شال مشرف" };
const when = (iso) => new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Cairo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

// g: api, render(), page(...), act, ask
export function createMod(g) {
  let role = null, board = null, name = "";

  async function load() { role = await g.api.myRole().catch(() => null); }
  async function refresh() {
    if (!role) return;
    try { board = await g.api.modBoard(); }
    catch (e) { toast(e.message, false); board = null; await load(); }
  }

  const picture = (photo) => `<img src="${face(null, false, photo)}" alt="">`;
  const actions = (photo, who, banned, keep) => `<div class="mod-act">
      ${keep ? `<button class="mini" data-mod="keep" data-photo="${esc(photo)}" data-who="${esc(who)}">${icon("check")} سليمة</button>` : ""}
      <button class="mini danger" data-mod="remove" data-photo="${esc(photo)}" data-who="${esc(who)}">${icon("trash-2")} شيلها</button>
      ${banned ? "" : `<button class="mini danger" data-mod="ban" data-photo="${esc(photo)}" data-who="${esc(who)}">${icon("ban")} شيلها واقفل الرفع</button>`}</div>`;
  const card = (photo, who, note, buttons) => `<div class="mod-card">${picture(photo)}<div><button class="mod-name" data-who-open="${esc(who)}">${esc(who)}</button><small>${note}</small>${buttons}</div></div>`;
  const panel = (title, body, empty) => `<div class="d-panel"><h4>${title}</h4>${body || `<p class="dim">${empty}</p>`}</div>`;

  function screen() {
    const wrap = (content) => g.page("scene-elders", "shield", role === "owner" ? "صاحب اللعبة" : "مشرف", "الإشراف", "البلاغات وصور اللاعيبة", content);
    if (!role) return wrap('<p class="dim">الصفحة دي للمشرفين بس.</p>');
    if (!board) return wrap('<p class="dim">بنجيب البلاغات…</p>');
    const reports = board.reports.map((r) => card(r.photo, r.name, `${r.reports} بلاغ · من ${when(r.first_at)}${r.hidden ? " · متخبية دلوقتي" : ""}${r.banned ? " · الرفع مقفول" : ""}`, actions(r.photo, r.name, r.banned, true))).join("");
    const photos = board.photos.map((p) => card(p.photo, p.name, p.banned ? "الرفع مقفول" : "ظاهرة", actions(p.photo, p.name, p.banned, false))).join("");
    const banned = board.banned.map((n) => `<div class="log-row"><span>${esc(n)}</span><button class="mini" data-unban="${esc(n)}">افتح الرفع</button></div>`).join("");
    const staff = board.staff ? `<div class="d-panel"><h4>المشرفين <small>انت بس اللي تعيّن وتشيل</small></h4>
        ${board.staff.map((s) => `<div class="log-row"><span>${esc(s.name)}</span>${s.role === "owner" ? "<small>صاحب اللعبة</small>" : `<button class="mini danger" data-dismiss="${esc(s.name)}">شيله</button>`}</div>`).join("")}
        <div class="row"><input class="text-in" data-mod-name maxlength="16" placeholder="اسم اللاعب في البلد" value="${esc(name)}" aria-label="اسم المشرف الجديد"><button class="mini" data-appoint>عيّنه مشرف</button></div></div>` : "";
    const log = board.log.map((l) => `<div class="log-row"><span><b>${esc(l.by || "—")}</b> ${DID[l.action] || esc(l.action)}${l.target ? ` · ${esc(l.target)}` : ""}</span><small class="num">${when(l.at)}</small></div>`).join("");
    return wrap(`${panel(`بلاغات مستنية <small class="num">${board.reports.length}</small>`, reports, "مفيش بلاغات.")}
      ${panel(`الصور المرفوعة <small class="num">${board.photos.length}</small>`, photos, "محدش رفع صورة.")}
      ${board.banned.length ? panel("الرفع مقفول عليهم", banned) : ""}
      ${staff}
      ${panel("سجل الإشراف <small>آخر 30</small>", log, "لسه مفيش.")}
      <button class="mini" data-go="mod">حدّث</button>`);
  }

  function wire(root, openProfile) {
    const on = (sel, fn) => root.querySelectorAll(sel).forEach((el) => (el.onclick = () => fn(el.dataset)));
    const done = async (message) => { board = await g.api.modBoard(); toast(message); };
    on("[data-mod]", async (d) => {
      const what = { keep: "الصورة سليمة، والبلاغات هتتقفل.", remove: "الصورة هتتشال ويتمسح ملفها.", ban: "الصورة هتتشال، ومش هيقدر يرفع تاني." }[d.mod];
      if (!(await g.ask("إشراف", `<p><b>${esc(d.who)}</b>: ${what}</p>`, "أيوه", "لأ"))) return;
      g.act(async () => {
        await g.api.modReview(d.photo, d.mod);
        if (d.mod !== "keep") await g.api.deletePhoto(d.photo).catch(() => toast("الصورة اتشالت من اللعبة، بس ملفها لسه متمسحش.", false));
        await done("اتعمل");
      });
    });
    on("[data-unban]", (d) => g.act(async () => { await g.api.modUnban(d.unban); await done("الرفع اتفتح"); }));
    root.querySelectorAll("[data-mod-name]").forEach((el) => (el.oninput = () => (name = el.value)));
    on("[data-appoint]", async () => {
      const who = name.trim();
      if (!who) return toast("اكتب اسم اللاعب.", false);
      if (!(await g.ask("تعيين مشرف", `<p><b>${esc(who)}</b> هيشوف البلاغات والصور، ويقدر يشيلها ويقفل الرفع.</p>`, "عيّنه", "لأ"))) return;
      g.act(async () => { await g.api.modSet(who, true); name = ""; await done("بقى مشرف"); });
    });
    on("[data-dismiss]", async (d) => {
      if (!(await g.ask("شيل مشرف", `<p><b>${esc(d.dismiss)}</b> مش هيبقى مشرف.</p>`, "شيله", "لأ"))) return;
      g.act(async () => { await g.api.modSet(d.dismiss, false); await done("اتشال"); });
    });
    on("[data-who-open]", (d) => openProfile(d.whoOpen));
  }

  return { load, refresh, screen, wire, role: () => role };
}
