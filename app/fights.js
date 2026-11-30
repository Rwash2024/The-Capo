// Fights, the hospital and the clinic. Like main.js, the screens only show what the server says.
import { esc, fmt, icon, toast, sfx, failed, face, flag, left, clock, suspense, fireworks } from "./ui.js";

const VENUES = { cafe: "القهوة", food: "المطعم" };
const SKIP_PRICE = 5; // رصيد, same as the server's skip_wait()

// g: what main.js lends us (api, state(), setState, act, ask, page, count, render, balance())
export function createFights(g) {
  let info = null, venue = "cafe", last = null;
  const S = () => g.state();
  const money = (n) => `<b class="num">${fmt(n)}$</b>`;
  const hurt = () => left(S().hospital_until) > 0;
  // half the charisma as a discount in percent, up to 35: same as the server's clinic()
  const off = () => Math.min(0.35, S().skill_charisma / 200);
  const bandage = () => Math.ceil(300 * (1 - off()));
  const fullCost = () => (hurt() ? Math.ceil(Math.ceil(left(S().hospital_until) / 60) * 200 * (1 - off())) : Math.ceil((100 - S().health) * 50 * (1 - off())));

  async function refresh(v) {
    if (v) venue = v;
    info = await g.api.fights(venue).catch(() => info);
  }
  function leave() { last = null; }

  // what happened to me while I was away
  let heard = "";
  function news() {
    if (!info?.news?.length) return "";
    const key = info.news.map((n) => `${n.name}:${n.cash}:${n.won}:${n.broke}`).join("|");
    if (key !== heard) { heard = key; sfx("typing", 0.5, 8000); }
    const rows = info.news.map((n) => {
      const what = n.broke ? `كسرك، وخسرت ${fmt(n.cash)}$${n.points ? ` و${fmt(n.points)} من قوتك` : ""}` : n.broke_them ? `هجم عليك وانت كسرته${n.cash ? `، وكسبت ${fmt(Math.floor(n.cash / 2))}$` : ""}` : n.won ? "ضربك" : "هجم عليك وانت غلبته";
      return `<div class="log-row"><span><b>${esc(n.name)}</b> ${what}</span>${n.revenge ? `<button class="mini danger" data-revenge="${esc(n.name)}">التار</button>` : ""}</div>`;
    }).join("");
    return `<div class="d-panel alarm"><h4>حصل وانت مش واخد بالك</h4>${rows}<button class="mini" data-fights-seen>تمام</button></div>`;
  }

  function result() {
    if (!last) return "";
    const ok = last.win;
    const gains = [
      `<span>صحتك <b class="num" dir="ltr">-${last.damage}</b></span>`,
      last.broke ? "<span>كسرته!</span>" : "",
      last.broken ? "<span>اتكسرت</span>" : "",
      last.cash ? `<span>${ok ? "كسبت" : "خسرت"} <b class="num">${fmt(last.cash)}$</b></span>` : "",
      last.points ? `<span>${ok ? "خدت" : "خسرت"} <b class="num">${fmt(last.points)}</b> من القوة</span>` : "",
    ].join("");
    return `<div class="res ${ok ? "" : "shake"}" style="--c:var(${ok ? "--green" : "--blood"})"><span class="line">${ok ? "غلبت" : "اتغلبت"} ${esc(last.name)}</span><div class="gains">${gains}</div></div>`;
  }

  const cantStart = () => (S().level < 3 ? "الخناقة من مستوى 3" : S().health < 20 ? "صحتك أقل من 20" : S().energy < 25 ? "محتاج 25 طاقة" : "");

  // on the cafe and restaurant pages: who is sitting here
  function here() {
    if (!info) return "";
    const why = cantStart(), open = info.people.filter((p) => !p.why);
    const rows = info.people.map((p) => `<div class="gang-row"><img class="avatar small" src="${face(p.class, p.female, p.avatar)}" alt="">
      <div><b>${flag(p.country)} ${esc(p.name)}</b><small>${esc(p.class)} · مستوى ${p.level}${p.why ? ` · ${esc(p.why)}` : ""}</small></div>
      <div class="gang-act">${p.why ? "" : `<button class="mini danger" data-fight="${esc(p.name)}" ${why ? "disabled" : ""}>اتخانق</button>`}</div></div>`).join("");
    const bots = open.length ? "" : `<p class="dim">مفيش حد تقدر تتخانق معاه دلوقتي. دول موجودين دايمًا (صحتك بس اللي على المحك):</p>
      ${info.bots.map((b) => `<div class="gang-row"><div><b>${esc(b.name)}</b><small>فرصتك ${b.chance}% · لو غلبته ${fmt(b.reward)}$</small></div>
        <div class="gang-act"><button class="mini" data-bot="${b.id}" ${why || !info.bot_left ? "disabled" : ""}>اتخانق</button></div></div>`).join("")}
      <small class="dim">فاضلك ${info.bot_left} من 10 النهارده.</small>`;
    return `${result()}<div class="d-panel"><h4>قاعدين معاك <small>25 طاقة · هجومك ${fmt(info.attack)} · دفاعك ${fmt(info.defense)}</small></h4>
      ${why ? `<p class="dim">${why}.${S().health < 20 ? ' <button class="mini" data-go="clinic">روح العيادة</button>' : ""}</p>` : ""}
      ${rows}${bots}<p class="dim">اللي بيطلب هنا بيفضل قاعد 10 دقايق، واللي يقعد ممكن حد يتخانق معاه.</p></div>`;
  }

  // the wait can be bought with رصيد, twice a day: time, never strength
  function skipButton() {
    const free = g.perks()[hurt() ? "hospital" : "jail"] || 0;
    if (free) return `<button class="big alt" data-skip>اخرج دلوقتي · ببلاش</button><small class="dim">من جوايزك. باقيلك ${free}.</small>`;
    const used = info && !info.skips_left, poor = g.balance() < SKIP_PRICE;
    return `<button class="big alt" data-skip ${used || poor ? "disabled" : ""}>اخرج دلوقتي · ${SKIP_PRICE} رصيد</button>
      <small class="dim">${used ? "استخدمتها مرتين النهارده." : poor ? `معاك ${fmt(g.balance())} رصيد بس.` : `مرتين في اليوم بالكتير. معاك ${fmt(g.balance())} رصيد.`}</small>`;
  }

  function hospitalScreen() {
    const cost = fullCost();
    return g.page("scene-hospital", "heart-pulse", "مستشفى البلد العام", "انت في المستشفى", "اتكسرت. مفيش سرقة ولا طلبات لحد ما تخرج",
      `${result()}${news()}<div class="d-panel center-box lose"><small>فاضل على خروجك</small><span class="timer num" data-until="${S().hospital_until}">${clock(left(S().hospital_until))}</span></div>
       <button class="big" data-clinic="1" ${S().cash < cost ? "disabled" : ""}>العيادة الخاصة: اخرج بصحة 100 · ${fmt(cost)}$</button>
       ${skipButton()}
       <p class="dim">لو استنيت هتخرج بصحة 50، وبعد الخروج 10 دقايق محدش يقدر يتخانق معاك.</p>`);
  }

  function clinicScreen() {
    if (hurt()) return hospitalScreen();
    const h = S().health, d = Math.round(off() * 100);
    return g.page("scene-clinic", "heart-pulse", "عيادة د. نادر في الأبراج", "العيادة", `صحتك <b class="num">${h}/100</b>`,
      `${news()}<div class="d-panel"><div class="lv-row"><span>الصحة</span><div class="bar"><i style="width:${h}%;--c:var(${h < 20 ? "--blood" : "--blue"})"></i></div><b class="num">${h}/100</b></div>
         <p class="dim">الصحة بترجع لوحدها نقطة كل دقيقتين. ولو أقل من 20 مينفعش تتخانق.</p></div>
       <button class="refill" data-digest ${!S().fullness || S().cash < 500 * S().level ? "disabled" : ""}>${icon("cup-soda")}<span><b>كوباية مهضّم · الشبع −50</b><small>${!S().fullness ? "بطنك فاضية" : `${fmt(500 * S().level)}$ · الشبع دلوقتي ${S().fullness}`}</small></span></button>
       <button class="refill" data-clinic="" ${h >= 100 || S().cash < bandage() ? "disabled" : ""}>${icon("bandage")}<span><b>غيار وتطهير · +20 صحة</b><small>${fmt(bandage())}$</small></span></button>
       <button class="refill" data-clinic="1" ${h >= 100 || S().cash < fullCost() ? "disabled" : ""}>${icon("heart-pulse")}<span><b>علاج كامل</b><small>${h >= 100 ? "صحتك مليانة" : `${fmt(fullCost())}$`}</small></span></button>
       ${d ? `<p class="dim">خصمك ${d}% علشان الكاريزما بتاعتك.</p>` : '<p class="dim">الكاريزما بتعملك خصم هنا، لحد 35%.</p>'}`);
  }

  /* ---------- clicks ---------- */
  const run = (fn) => g.act(async () => { await fn(); await refresh(); });

  function fight(name, request) {
    return run(async () => {
      let r;
      await suspense(`خناقة مع ${name}`, 50, async () => { r = await request(); });
      g.setState(r.state);
      last = { ...r, name };
      sfx("fight", 0.7);
      if (r.win) { if (r.broke) fireworks(); toast(r.broke ? `كسرت ${name}` : `غلبت ${name}`); }
      else { setTimeout(() => failed(false), 500); toast("اتغلبت", false); }
    });
  }

  function wire(root) {
    const on = (sel, fn) => root.querySelectorAll(sel).forEach((el) => (el.onclick = () => fn(el.dataset)));
    on("[data-fight]", async (d) => {
      if (await g.ask(`تتخانق مع ${esc(d.fight)}؟`, `<p>بـ 25 طاقة. لو اتغلبت صحتك هتنزل جامد، ولو وصلت صفر هتخسر فلوس من اللي في إيدك وقوة.</p>`, "اتخانق", "لأ"))
        fight(d.fight, () => g.api.fight(d.fight, venue));
    });
    on("[data-revenge]", async (d) => {
      if (await g.ask(`تاخد تارك من ${esc(d.revenge)}؟`, "<p>بـ 25 طاقة، من أي مكان.</p>", "التار", "لأ"))
        fight(d.revenge, () => g.api.fight(d.revenge, venue));
    });
    on("[data-bot]", (d) => {
      const b = info.bots.find((x) => x.id === Number(d.bot));
      fight(b.name, () => g.api.fightBot(b.id));
    });
    on("[data-fights-seen]", () => run(() => g.api.fightsSeen()));
    on("[data-digest]", () => run(async () => { g.setState(await g.api.takeDigestive()); sfx("join"); toast("الشبع نزل"); }));
    on("[data-clinic]", async (d) => {
      const full = !!d.clinic, cost = full ? fullCost() : bandage();
      if (await g.ask(full ? "علاج كامل؟" : "غيار وتطهير؟", `<p>بـ ${money(cost)}.</p>`, "عالج", "لأ"))
        run(async () => { const r = await g.api.clinic(full); g.setState(r.state); last = null; sfx("cash"); toast("بالشفا"); });
    });
    on("[data-skip]", async () => {
      if (await g.ask("تخرج دلوقتي؟", g.perks()[hurt() ? "hospital" : "jail"] ? "<p>من جوايزك، ببلاش.</p>" : `<p>بـ <b class="num">${SKIP_PRICE}</b> رصيد.</p>`, "اخرج", "لأ"))
        run(async () => { const r = await g.api.skipWait(); g.setState(r.state); last = null; sfx("cash"); toast("خرجت"); });
    });
  }

  return { refresh, leave, news, here, skipButton, hospitalScreen, clinicScreen, wire, venues: VENUES };
}
