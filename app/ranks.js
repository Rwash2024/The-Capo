// "أوائل النصابين": the second tab of the ranking. Players by how many others they broke; the filters work on this phone.
import { esc, fmt, face, flag, nameTag, toast, COUNTRIES } from "./ui.js";

// g: api, me(), classes, levelName(level), open(name) = that player's profile
export function createScammers(g) {
  let list = null;
  const pick = { country: "", cls: "", level: "", find: "" };

  async function refresh() {
    try { list = await g.api.topScammers(); }
    catch (e) { toast(e.message, false); list = list || []; }
  }

  const matches = (r) => (!pick.country || r.country === pick.country) && (!pick.cls || r.class === pick.cls)
    && (!pick.level || r.level === Number(pick.level)) && (!pick.find || r.name.toLowerCase().includes(pick.find.trim().toLowerCase()));
  const open = (r) => (r.name === g.me().name ? "" : esc(r.name));
  const who = (r) => `<span class="p-face"><img class="avatar" src="${face(r.class, r.female, r.avatar)}" alt=""><i class="dot${r.online ? " on" : ""}" title="${r.online ? "متصل" : "مش متصل"}"></i></span>
    <span class="sc-who"><b>${flag(r.country)} ${nameTag(r.name, r.name_effect)}</b><small>${esc(r.class)} · ${r.level} ${esc(g.levelName(r.level))}</small><small>الاحترام: <span class="num">${fmt(r.respect)}</span></small></span>`;
  const score = (r) => `<span class="sc-score"><b class="num">${fmt(r.breaks)}</b><small>كسر</small></span>`;

  // the list under the filters: the first three stand on a podium, but only when nothing is filtered
  function results() {
    if (!list) return '<p class="dim">بنجيب الأوائل…</p>';
    if (!list.length) return '<p class="dim">لسه محدش كسر حد في الجولة دي. الخناقة في القهوة والمطعم.</p>';
    const rows = list.map((r, i) => ({ ...r, rank: i + 1 })).filter(matches);
    if (!rows.length) return '<p class="dim">مفيش حد بالمواصفات دي.</p>';
    const plain = !Object.values(pick).some(Boolean), top = plain ? rows.slice(0, 3) : [];
    return `${top.length ? `<div class="podium">${top.map((r) => `<button class="pod p${r.rank}" data-profile="${open(r)}"><em class="num">${r.rank}</em>${who(r)}${score(r)}</button>`).join("")}</div>` : ""}
      <div class="sc-list">${rows.slice(top.length).map((r) => `<button class="sc-row${r.name === g.me().name ? " me" : ""}" data-profile="${open(r)}"><em class="num">${r.rank}</em>${who(r)}${score(r)}</button>`).join("")}</div>`;
  }

  const select = (key, all, options) => `<select data-sc="${key}" aria-label="${all}"><option value="">${all}</option>${options.map(([v, t]) => `<option value="${v}"${String(pick[key]) === String(v) ? " selected" : ""}>${t}</option>`).join("")}</select>`;
  function screen() {
    const levels = [...new Set((list || []).map((r) => r.level))].sort((a, b) => a - b);
    return `<div class="sc-filters">
        ${select("country", "كل الدول", Object.entries(COUNTRIES))}
        ${select("cls", "كل الشخصيات", g.classes.map((c) => [c, c]))}
        ${select("level", "كل المستويات", levels.map((l) => [l, `${l} ${esc(g.levelName(l))}`]))}
        <input data-sc="find" type="search" maxlength="16" placeholder="دوّر على لاعب" aria-label="دوّر على لاعب" value="${esc(pick.find)}">
      </div><div class="sc-results">${results()}</div>`;
  }

  function wire(root) {
    const box = root.querySelector(".sc-results");
    if (!box) return;
    const cards = () => box.querySelectorAll("[data-profile]").forEach((el) => (el.onclick = () => g.open(el.dataset.profile || null)));
    // only the results are redrawn, so typing keeps its place
    root.querySelectorAll("[data-sc]").forEach((el) => (el.oninput = () => { pick[el.dataset.sc] = el.value; box.innerHTML = results(); cards(); }));
    cards();
  }

  return { refresh, screen, wire };
}
