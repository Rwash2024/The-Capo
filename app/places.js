// Four places: the alley's missions, projects, the warehouse and the bank.
// Like main.js, the screens only show what the server says; every change is a server call.
import { esc, fmt, icon, toast, sfx, left, clock, setWinners } from "./ui.js";

// g: what main.js lends us (api, state(), setState, act, ask, page, count, day(), dayStart(), render)
export function createPlaces(g) {
  let projects = [], mine = [], goods = [], market = [], plans = [], missions = [], progress = [], badges = [], got = [], medals = [], quay = null, wallet = null, ups = [], perks = {};
  const typed = { deposit: "", withdraw: "", invest: "", code: "", qty: {} };
  const balance = () => wallet?.balance ?? 0;
  const S = () => g.state();
  const money = (n) => `<b class="num">${fmt(n)}$</b>`;

  async function refresh() {
    perks = (await g.api.myPerks().catch(() => null)) || perks;
    [mine, market, progress, got, quay, wallet, ups] = await Promise.all([g.api.myProjects().catch(() => mine), g.api.market().catch(() => market), g.api.myHara().catch(() => progress), g.api.myAchievements().catch(() => got), g.api.harbor().catch(() => quay), g.api.wallet().catch(() => wallet), g.api.upgrades().catch(() => ups)]);
    // a new achievement is announced once, the moment the server gives it
    const fresh = got.filter((x) => x.fresh).map((x) => badges.find((b) => b.id === x.id)).filter(Boolean);
    if (fresh.length) {
      sfx("intro");
      toast(fresh.length > 3 ? `🎖 خدت ${g.count(fresh.length, "إنجاز", "إنجازات")} جديدة` : `🎖 إنجاز جديد: ${fresh.map((b) => b.name).join(" و")}`);
      got = got.map((x) => ({ ...x, fresh: false }));
    }
  }
  async function loadMedals() { medals = await g.api.medals().catch(() => medals); setWinners(medals); }
  async function load() {
    [projects, goods, plans, missions, badges] = await Promise.all([g.api.projects(), g.api.goods(), g.api.bankPlans(), g.api.haraMissions(), g.api.achievements()].map((p) => p.catch(() => [])));
    await Promise.all([refresh(), loadMedals()]);
  }

  /* ---------- the alley's missions ---------- */
  const reward = (m) => [m.reward_credits && fmt(m.reward_credits) + " رصيد", m.reward_cash && fmt(m.reward_cash) + "$", m.reward_coupons && g.count(m.reward_coupons, "كوبون", "كوبونات")].filter(Boolean).join(" · ");
  const GO = { rob: "rob", weapon: "workshop", armor: "workshop", gearcount: "workshop", train: "gym", project: "projects", bank: "bank", trade: "store" };
  function haraRow(p) {
    const m = missions.find((x) => x.id === p.id);
    if (!m) return "";
    const done = p.have >= m.need;
    return `<div class="task${p.claimed ? " claimed" : ""}"><div class="lv-row"><span>${esc(m.title)}</span><div class="bar"><i style="width:${Math.min(100, (p.have / m.need) * 100)}%;--c:${done ? "var(--green)" : "var(--lamp)"}"></i></div><b class="num">${fmt(p.have)}/${fmt(m.need)}</b></div>
      <div class="task-foot"><small class="dim">الجايزة: ${reward(m)}</small>${p.claimed ? `<small class="dim">${icon("check")} استلمت</small>`
        : done ? `<button class="mini claim" data-hara="${m.id}">استلم</button>`
        : `<button class="mini" data-go="${GO[m.kind]}"${m.kind === "rob" ? ` data-mission-op="${m.target}"` : ""}>روح</button>`}</div></div>`;
  }
  function haraScreen() {
    const open = progress.filter((p) => p.id < 200), big = progress.filter((p) => p.id >= 200);
    const levels = [...new Set(open.map((p) => missions.find((m) => m.id === p.id)?.level))].filter(Boolean).sort((a, b) => b - a);
    const box = (title, rows) => `<div class="d-panel daily"><h4>${title}</h4>${rows.map(haraRow).join("")}</div>`;
    const doneCount = progress.filter((p) => p.claimed).length;
    return g.page("scene-mentor", "map", "شغل على الجنب بجوايز", "مهمات الحارة", `خلّصت <b class="num">${doneCount}</b> من <b class="num">${progress.length}</b> مهمة مفتوحة`,
      `<p class="dim">كل مستوى بيفتح 3 مهمات (لحد مستوى 10). اللي عملته قبل ما المهمة تتفتح محسوب.</p>
       ${box("تحديات كبيرة <small>على مدار الجولة كلها</small>", big)}
       ${levels.map((l) => box(`مهمات مستوى ${l}`, open.filter((p) => missions.find((m) => m.id === p.id)?.level === l))).join("")}`);
  }

  /* ---------- upgrades: they take game days, one at a time ---------- */
  const STORE_COSTS = [25000, 75000, 200000, 500000, 1200000];
  const gameDays = (n) => (n === 1 ? "يوم لعبة" : n === 2 ? "يومين لعبة" : `${n} أيام لعبة`);
  const up = (item) => ups.find((u) => u.item === item);
  const stage = (item) => up(item)?.level || 0;
  const busyUp = () => ups.find((u) => u.done_at && left(u.done_at) > 0);
  function upgradeBox(item, cost) {
    const top = item === 0 ? 5 : 6, n = stage(item), u = up(item), running = u?.done_at && left(u.done_at) > 0;
    const head = `<span class="up-stage">تطوير <b class="num">${n}/${top}</b></span>`;
    if (running) return `<div class="up-row">${head}<span>بيتطوّر · فاضل <b class="num" data-until="${u.done_at}">${clock(left(u.done_at))}</b></span><button class="mini claim" data-finish>خلّص دلوقتي · ${perks.finish > 0 ? `ببلاش (باقي ${perks.finish})` : `${u.finish_price} رصيد`}</button></div>`;
    if (n >= top) return `<div class="up-row">${head}<span class="gear-on">وصلت للآخر</span></div>`;
    const days = gameDays(n + 1);
    return `<div class="up-row">${head}<span class="dim">ياخد ${days}</span><button class="mini" data-upgrade="${item}" data-cost="${cost}" ${busyUp() || S().cash < cost ? "disabled" : ""}>طوّر · ${fmt(cost)}$</button></div>`;
  }

  /* ---------- projects ---------- */
  const owned = (id) => mine.find((x) => x.project_id === id)?.qty || 0;
  // a new unit costs as much more as its stages give, counting one still being built
  const priceNow = (p) => Math.round(p.price * 1.15 ** owned(p.id) * (1 + 0.25 * (stage(p.id) + (up(p.id)?.done_at && left(up(p.id).done_at) > 0 ? 1 : 0))));
  const incomeOf = (p) => p.income * (1 + 0.25 * stage(p.id));
  const daily = () => projects.reduce((a, p) => a + incomeOf(p) * owned(p.id), 0);
  const waiting = () => Math.round(daily() * Math.max(0, Math.min(4, g.day() - (S().income_day || g.day()))) * g.perk().income_mult);
  function projectsScreen() {
    const due = waiting();
    const card = (p) => {
      const n = owned(p.id), locked = S().level < p.min_level, cost = priceNow(p);
      const action = locked ? `<span class="chance locked">${icon("lock")} مستوى ${p.min_level}</span>`
        : n >= 10 ? '<span class="gear-on">وصلت للآخر</span>'
        : `<button class="mini buy" data-project="${p.id}" ${S().cash < cost ? "disabled" : ""}>اشتري · ${fmt(cost)}$</button>`;
      return `<div class="gear${n ? " on" : ""}${locked ? " locked" : ""}"><div class="gear-ic">${icon("store")}</div>
        <div class="gear-txt"><b>${esc(p.name)}${n ? ` <span class="num">×${n}</span>` : ""}</b><small>${esc(p.note)}</small><span class="num gear-pow">+${fmt(incomeOf(p))}$ كل يوم لعبة${n ? ` · بيجيبلك ${fmt(incomeOf(p) * n)}$` : ""}</span></div>
        <div class="gear-act">${action}</div>${n ? upgradeBox(p.id, Math.round(p.price * 0.25 * n)) : ""}</div>`;
    };
    return g.page("scene-projects", "store", "فلوس بتيجي وانت قاعد", "المشاريع", `دخلك كل يوم لعبة: ${money(daily())}`,
      `<button class="refill" data-collect ${due ? "" : "disabled"}>${icon("hand-coins")}<span><b>لمّ الإيراد</b><small>${due ? `${fmt(due)}$ مستنياك` : daily() ? "مفيش إيراد لسه. استنى يوم اللعبة الجاي." : "اشتري أول مشروع."}</small></span></button>
       <p class="dim">الإيراد بيتجمع كل يوم لعبة (6 ساعات) لحد 4 أيام بس، فعدّي لمّه. كل وحدة جديدة أغلى 15%، وأقصى حاجة 10 من كل نوع. والفلوس اللي بتحطها هنا بتزوّد <b>احترامك</b>.</p>
       <p class="dim">كل <b>تطوير</b> بيزوّد دخل المشروع 25%، وبياخد وقت (التطوير رقم 3 بياخد 3 أيام لعبة). تطوير واحد في المرة، والمشروع بيفضل شغال.</p>
       <div class="gear-list">${projects.map(card).join("")}</div>`);
  }

  /* ---------- warehouse ---------- */
  function storeScreen() {
    const free = market[0]?.room ?? 0, room = Math.max(0, free), size = 100 + 50 * (S().level - 1) + 100 * stage(0), held = market.reduce((n, x) => n + x.qty, 0), ship = market.find((m) => m.ship);
    const card = (m) => {
      const good = goods.find((x) => x.id === m.good_id);
      if (!good) return "";
      const max = Math.max(0, Math.min(room, Math.floor(S().cash / m.price)));
      const gain = m.sell * m.qty - m.paid;
      const level = m.price < good.base_price * 0.95 ? '<span style="color:var(--green)">رخيصة</span>' : m.price > good.base_price * 1.15 ? '<span style="color:var(--blood)">غالية</span>' : "سعر عادي";
      return `<div class="gear stock${m.ship ? " on" : ""}"><div class="gear-ic">${icon(m.ship ? "ship" : "package")}</div>
        <div class="gear-txt"><b>${esc(good.name)}</b><span class="num gear-pow">الشرا ${fmt(m.price)}$ · البيع ${fmt(m.sell)}$</span><small>${level}${m.qty ? ` · معاك ${fmt(m.qty)}${m.can_sell ? ` · ${gain >= 0 ? "مكسب" : "خسارة"} ${fmt(Math.abs(gain))}$` : " · البيع من بكرة"}` : ""}</small></div>
        <div class="gear-act trade">
          <input type="number" inputmode="numeric" min="1" max="${max}" placeholder="${max}" value="${esc(typed.qty[m.good_id] ?? "")}" data-qty="${m.good_id}" aria-label="كمية ${esc(good.name)}">
          <button class="mini buy" data-buy-good="${m.good_id}" ${max ? "" : "disabled"}>اشتري</button>
          <button class="mini claim" data-sell-good="${m.good_id}" ${m.can_sell ? "" : "disabled"}>بيع الكل</button></div></div>`;
    };
    return g.page("district-black", "package", "تحت الأرض في السوق السودا", "المخزن", room ? `فاضي <b class="num">${fmt(room)}</b> من <b class="num">${fmt(size)}</b> مكان` : `المخزن مليان: معاك <b class="num">${fmt(held)}</b> والمساحة <b class="num">${fmt(size)}</b>`,
      `${room ? "" : `<div class="hint">${icon("package")} <b>مفيش مكان تشتري.</b> بيع حاجة، أو وسّع المخزن.${held > size ? " البضاعة الزيادة بتفضل معاك ومبتضيعش." : ""}</div>`}
       ${ship ? `<div class="hint">${icon("ship")} <b>مركب في الميناء</b> بيشتري ${esc(goods.find((x) => x.id === ship.good_id)?.name || "")} بسعر عالي، النهارده بس.</div>` : ""}
       <p class="dim">اشتري لما السعر يبقى رخيص وبيع لما يغلى. السعر بيتغير كل يوم لعبة، ومينفعش تبيع في نفس اليوم اللي اشتريت فيه. سيب خانة الكمية فاضية علشان تشتري أقصى حاجة. والمخزن بيكبر مع كل مستوى، وكمان بالتوسيع (+100 مكان).</p>
       <div class="d-panel"><h4>توسيع المخزن</h4>${upgradeBox(0, STORE_COSTS[stage(0)] || 0)}</div>
       <div class="gear-list">${market.map(card).join("")}</div>`);
  }

  /* ---------- the ships' quay: who is docked today, who is coming, and the captain's tip ---------- */
  const goodName = (id) => goods.find((x) => x.id === id)?.name || "";
  // a countdown to the start of a game day
  const until = (day) => { const at = g.dayStart(day); return at ? `<b class="num" data-until="${at}">${clock(left(at))}</b>` : ""; };
  function harborScreen() {
    const head = (sub, body) => g.page(quay?.now ? "district-port" : "scene-quay", "ship", "المراكب بتيجي وتمشي", "رصيف المراكب", sub, body);
    if (!quay?.next) return head("", '<p class="dim">مقدرناش نوصل للرصيف. جرّب تاني بعد شوية.</p><button class="mini" data-go="harbor">حدّث</button>');
    const m = market.find((x) => x.good_id === quay.now), next = quay.next[0];
    const docked = quay.now
      ? `<div class="d-panel docked"><h4>مركب راسي دلوقتي <small>هيمشي بعد ${until(quay.day + 1)}</small></h4>
          <p class="ship-wants">${icon("ship")} عايز <b>${esc(goodName(quay.now))}</b></p>
          ${m ? `<p class="dim">بيشتري الوحدة بـ ${money(m.sell)} (سعرها في السوق النهارده ${money(m.price)}). ${m.qty ? `معاك <b class="num">${fmt(m.qty)}</b>.` : "مفيش معاك منها."}</p>` : ""}
          <button class="big" data-sell-good="${quay.now}" ${m?.can_sell ? "" : "disabled"}>${m?.can_sell ? `بيع الكل · ${fmt(m.sell * m.qty)}$` : m?.qty ? "اشتريتها النهارده: البيع من بكرة" : "مفيش حاجة تبيعها"}</button></div>`
      : `<div class="d-panel center-box"><p>${icon("anchor")} الرصيف فاضي دلوقتي</p>${next ? `<small class="dim">أقرب مركب بعد ${until(next.day)}</small>` : ""}</div>`;
    const rows = quay.next.map((n) => `<div class="log-row"><span>${icon("ship")} يوم <b class="num">${n.day}</b> · ${n.good_id ? `عايز <b>${esc(goodName(n.good_id))}</b>` : "عايز إيه؟ محدش يعرف"}</span><small>بعد ${until(n.day)}</small></div>`).join("");
    // the captain is always there; what he says changes once his tip is paid for. His lines are our own
    const poor = next && balance() < quay.tip_price;
    const say = !next ? "خلاص، مفيش مراكب تانية الجولة دي."
      : next.good_id ? `اسمعها ومتقولش إني قلت: مركب يوم <b class="num">${next.day}</b> هيشتري <b>${esc(goodName(next.good_id))}</b>. والشاطر يخزّن منها وهي رخيصة.`
      : "مش فاضي للرغي. عايز تعرف المركب الجاي هيشتري إيه؟ كل كلمة بتمنها.";
    const pay = next && !next.good_id
      ? `<button class="big" data-tip ${poor ? "disabled" : ""}>معلومة · ${quay.tip_price ? `${fmt(quay.tip_price)} رصيد` : "ببلاش من جوايزك"}</button><small class="dim">معاك <b class="num">${fmt(balance())}</b> رصيد${poor ? " · مش كفاية" : ""}</small>` : "";
    const tip = `<div class="d-panel captain-card"><img src="art/scene-captain.jpg" alt=""><div><small class="dim">القبطان</small><p class="say">«${say}»</p>${pay}</div></div>`;
    return head(`النهارده يوم <b class="num">${quay.day}</b>`,
      `${docked}<div class="d-panel"><h4>المراكب الجاية</h4>${rows || '<p class="dim">مفيش مراكب تانية في الجولة دي.</p>'}</div>${tip}
       <p class="dim">المركب بيشتري صنف واحد بسعر عالي، ويوم لعبة واحد بس. والبضاعة اللي اشتريتها النهارده متتباعش غير من بكرة.</p>
       <button class="mini" data-go="store">روح اشتري بضاعة</button>`);
  }

  /* ---------- رصيدك: the paid balance. No real payment yet: the welcome gift and codes ---------- */
  const REASONS = { gift: "هدية البداية", code: "كود", captain_tip: "معلومة القبطان", finish_upgrade: "خلّصت تطوير", skip: "خرجت بدري", prize: "جايزة آخر الجولة" };
  const reasonOf = (r) => REASONS[r] || (r.startsWith("challenge:") ? "تحدي كبير" : esc(r));
  function walletScreen() {
    const when = (at) => new Date(at).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Cairo" });
    const rows = (wallet?.log || []).map((l) => `<div class="log-row"><span>${reasonOf(l.reason)} <b class="num" dir="ltr" style="color:var(${l.amount > 0 ? "--green" : "--blood"})">${l.amount > 0 ? "+" : ""}${fmt(l.amount)}</b></span><small class="num">${when(l.at)}</small></div>`).join("");
    return g.page("district-towers", "gem", "بيفضل معاك بين الجولات", "رصيدك", "",
      `<div class="d-panel center-box"><small class="dim">معاك</small><b class="num vault">${fmt(balance())}</b><span>رصيد</span></div>
       <div class="d-panel"><h4>معاك كود؟</h4><div class="row"><input class="text-in" data-code maxlength="24" value="${esc(typed.code)}" placeholder="اكتب الكود" dir="ltr" aria-label="الكود"><button class="mini" data-redeem>فعّل</button></div></div>
       <div class="d-panel"><h4>بتصرفه في إيه؟</h4><p class="dim">معلومة القبطان في رصيف المراكب، و"خلّص دلوقتي" للتطوير.</p>
         <p class="dim">وتقدر تكسب رصيد ببلاش من التحديات الكبيرة في المهمات (100 في الجولة).</p><button class="mini" data-go="harbor">روح للرصيف</button>
         <p class="dim">الشحن بفلوس حقيقية لسه مش متاح.</p></div>
       <div class="d-panel"><h4>السجل <small>آخر 30 حركة · بتوقيت القاهرة</small></h4>${rows || '<p class="dim">لسه مفيش حركة.</p>'}</div>`);
  }

  /* ---------- bank ---------- */
  function bankScreen() {
    const s = S(), running = plans.find((p) => p.id === s.invest_plan), top = 200000 * s.level, ready = running && g.day() >= s.invest_due;
    const field = (key, label, max) => `<label class="field">${label}<input type="number" inputmode="numeric" min="1" max="${max}" value="${esc(typed[key])}" data-money="${key}" placeholder="المبلغ"></label>`;
    const invest = running
      ? `<p>${esc(running.name)}: حطيت ${money(s.invest_amount)}، وهترجعلك ${money(Math.round(s.invest_amount * (1 + Number(running.rate))))} ${ready ? "دلوقتي" : `يوم <b class="num">${s.invest_due}</b> (النهارده يوم ${g.day()})`}.</p>
         <button class="big" data-take ${ready ? "" : "disabled"}>${ready ? "استلم فلوسك" : "لسه مخلصش"}</button>`
      : `${field("invest", `المبلغ من الفلوس اللي في إيدك (1,000$ لـ ${fmt(top)}$)`, top)}
         <div class="list">${plans.map((p) => `<button class="op" data-invest="${p.id}"><div><b>${esc(p.name)}</b><small>${p.days} أيام لعبة · مكسب ${Math.round(p.rate * 100)}%</small></div><span class="go">استثمر</span></button>`).join("")}</div>`;
    return g.page("scene-bank", "landmark", "فلوسك في أمان", "البنك", `في البنك: ${money(s.bank || 0)} · في إيدك: ${money(s.cash)}`,
      `<div class="d-panel"><h4>إيداع <small>عمولة 5%</small></h4>${field("deposit", "حط في البنك", s.cash)}
         <div class="row"><button class="big" data-deposit>إيداع</button><button class="mini" data-fill-money="deposit">الكل</button></div></div>
       <div class="d-panel"><h4>سحب <small>من غير عمولة</small></h4>${field("withdraw", "اسحب من البنك", s.bank || 0)}
         <div class="row"><button class="big alt" data-withdraw>سحب</button><button class="mini" data-fill-money="withdraw">الكل</button></div></div>
       <div class="d-panel"><h4>استثمار <small>استثمار واحد في المرة، والفلوس بتتقفل لحد ما يخلص</small></h4>${invest}</div>`);
  }

  /* ---------- achievements and medals: looks only ---------- */
  const medalIcon = (m) => ((m.kind === "overall" || m.kind === "scam") && ["🥇", "🥈", "🥉"][m.rank - 1]) || "🏅";
  const medalRows = (list) => list.map((m) => `<div class="medal${m.name === g.me().name ? " me" : ""}"><span class="medal-ic">${medalIcon(m)}</span><div><b>${esc(m.title)}</b><small>${esc(m.name)} · جولة ${m.round_no}</small></div></div>`).join("");
  function badgesScreen() {
    const done = got.filter((x) => x.done).length, mineMedals = medals.filter((m) => m.name === g.me().name);
    const card = (b) => {
      const p = got.find((x) => x.id === b.id) || { have: 0, done: false };
      return `<div class="ach${p.done ? " done" : ""}"><span class="ach-ic">${p.done ? "🎖" : icon("lock")}</span><b>${esc(b.name)}</b><small>${esc(b.note)}</small>
        <div class="bar"><i style="width:${Math.min(100, (p.have / b.need) * 100)}%;--c:${p.done ? "var(--green)" : "var(--lamp)"}"></i></div><small class="num">${fmt(p.have)}/${fmt(b.need)}</small></div>`;
    };
    return g.page("scene-elders", "award", "اللي عملته بيفضل", "إنجازاتي", `خدت <b class="num">${done}</b> من <b class="num">${badges.length}</b> إنجاز`,
      `<div class="d-panel"><h4>ميدالياتي <small>بتتوزع لما الجولة تخلص، وبتفضل معاك</small></h4>${mineMedals.length ? medalRows(mineMedals) : '<p class="dim">لسه. في آخر الجولة: أول 3 بالاحترام، وأحسن واحد في كل شخصية وكل بلد، وملك السرقات، وأكبر خزنة.</p>'}</div>
       <div class="ach-grid">${badges.map(card).join("")}</div>`);
  }
  // shown instead of the closed places once the round is over
  function roundEndScreen() {
    const last = medals.length ? Math.max(...medals.map((m) => m.round_no)) : 0, list = medals.filter((m) => m.round_no === last);
    return g.page("scene-city", "flag", "الجولة خلصت", "نتيجة الجولة", "استراحة لحد الجولة الجاية",
      `<div class="d-panel"><h4>أبطال الجولة</h4>${list.length ? medalRows(list) : '<p class="dim">بنحسب النتيجة. حدّث الصفحة.</p>'}</div><p class="dim">الترتيب والإنجازات لسه مفتوحين.</p>`);
  }

  /* ---------- clicks ---------- */
  const run = (fn) => g.act(fn);
  async function move(sign) {
    const key = sign > 0 ? "deposit" : "withdraw", n = Math.floor(Number(typed[key]));
    if (!(n > 0)) return toast("اكتب المبلغ.", false);
    await run(async () => { g.setState(await g.api.bankMove(sign * n)); typed[key] = ""; sfx("cash"); toast(sign > 0 ? "اتحطوا في البنك" : "سحبت فلوسك"); });
  }
  function wire(root) {
    const on = (sel, fn) => root.querySelectorAll(sel).forEach((el) => (el.onclick = () => fn(el.dataset)));
    root.querySelectorAll("[data-money]").forEach((el) => (el.oninput = () => (typed[el.dataset.money] = el.value)));
    root.querySelectorAll("[data-qty]").forEach((el) => (el.oninput = () => (typed.qty[el.dataset.qty] = el.value)));
    on("[data-hara]", (d) => run(async () => { const r = await g.api.claimHara(Number(d.hara)); g.setState(r.state); sfx("cash"); toast("الجايزة وصلت: " + reward({ reward_credits: r.credits, reward_cash: r.cash, reward_coupons: r.coupons })); }));
    on("[data-project]", async (d) => {
      const p = projects.find((x) => x.id === Number(d.project));
      if (await g.ask(`تشتري ${esc(p.name)}؟`, `<p>بـ ${money(priceNow(p))}، وهيجيبلك ${money(p.income)} كل يوم لعبة.</p>`, "اشتري", "لأ"))
        run(async () => { g.setState(await g.api.buyProject(p.id)); sfx("cash"); toast(`${p.name} بقى بتاعك`); });
    });
    on("[data-collect]", () => run(async () => { const r = await g.api.collectProjects(); g.setState(r.state); sfx("cash"); toast(`لمّيت ${fmt(r.amount)}$`); }));
    on("[data-buy-good]", (d) => {
      const m = market.find((x) => x.good_id === Number(d.buyGood));
      const max = Math.min(m.room, Math.floor(S().cash / m.price)), n = Math.floor(Number(typed.qty[m.good_id] || max));
      if (!(n > 0)) return toast("اكتب الكمية.", false);
      run(async () => { g.setState(await g.api.buyGoods(m.good_id, n)); typed.qty[m.good_id] = ""; sfx("join"); toast(`اشتريت ${fmt(n)}`); });
    });
    on("[data-sell-good]", (d) => run(async () => { const r = await g.api.sellGoods(Number(d.sellGood)); g.setState(r.state); sfx("cash"); toast(`بعت بـ ${fmt(r.amount)}$ (${r.profit >= 0 ? "مكسب" : "خسارة"} ${fmt(Math.abs(r.profit))}$)`, r.profit >= 0); }));
    on("[data-tip]", async () => {
      if (await g.ask("معلومة من القبطان", `<img class="captain" src="art/scene-captain.jpg" alt=""><p>بـ <b class="num">${fmt(quay.tip_price)}</b> رصيد، هتعرف المركب الجاي عايز إيه.</p>`, "ادفع", "لأ"))
        run(async () => { const r = await g.api.buyTip(); g.setState(r.state); sfx("cash"); toast(`المركب الجاي عايز ${goodName(r.good_id)}`); });
    });
    root.querySelectorAll("[data-code]").forEach((el) => (el.oninput = () => (typed.code = el.value)));
    on("[data-redeem]", () => {
      const code = typed.code.trim();
      if (!code) return toast("اكتب الكود.", false);
      run(async () => {
        const r = await g.api.redeem(code);
        if (!r.ok) return toast(r.message, false);
        typed.code = ""; sfx("cash"); toast(`+${fmt(r.amount)} رصيد`);
      });
    });
    on("[data-upgrade]", async (d) => {
      const item = Number(d.upgrade), name = item ? projects.find((x) => x.id === item)?.name : "المخزن", n = stage(item) + 1;
      if (await g.ask(`تطوّر ${esc(name)}؟`, `<p>بـ ${money(Number(d.cost))}، وهيخلص بعد ${gameDays(n)}${n === 1 ? " (6 ساعات)" : ""}. مش هتقدر تطوّر حاجة تانية لحد ما يخلص.</p>`, "طوّر", "لأ"))
        run(async () => { g.setState(await g.api.startUpgrade(item)); sfx("join"); toast("التطوير بدأ"); });
    });
    on("[data-finish]", async () => {
      const u = busyUp();
      if (!u) return;
      if (!(perks.finish > 0) && u.finish_price > balance()) return toast("رصيدك مش كفاية.", false);
      if (await g.ask("تخلّص التطوير دلوقتي؟", perks.finish > 0 ? "<p>من جوايزك، ببلاش.</p>" : `<p>بـ <b class="num">${u.finish_price}</b> رصيد. معاك <b class="num">${fmt(balance())}</b>.</p>`, "خلّصه", "لأ"))
        run(async () => { const r = await g.api.finishUpgrade(); g.setState(r.state); sfx("cash"); toast("التطوير خلص"); });
    });
    on("[data-deposit]", () => move(1));
    on("[data-withdraw]", () => move(-1));
    on("[data-fill-money]", (d) => { typed[d.fillMoney] = String(d.fillMoney === "deposit" ? S().cash : S().bank || 0); g.render(); });
    on("[data-invest]", async (d) => {
      const p = plans.find((x) => x.id === Number(d.invest)), n = Math.floor(Number(typed.invest));
      if (!(n >= 1000)) return toast("اكتب المبلغ (1,000$ على الأقل).", false);
      if (await g.ask(esc(p.name), `<p>هتقفل ${money(n)} لمدة ${p.days} أيام لعبة، وترجعلك ${money(Math.round(n * (1 + Number(p.rate))))}.</p>`, "استثمر", "لأ"))
        run(async () => { g.setState(await g.api.invest(p.id, n)); typed.invest = ""; sfx("cash"); toast("الاستثمار بدأ"); });
    });
    on("[data-take]", () => run(async () => { const r = await g.api.collectInvestment(); g.setState(r.state); sfx("cash"); toast(`رجعلك ${fmt(r.amount)}$`); }));
  }

  const nextMission = () => progress.filter((p) => !p.claimed)
    .map((p) => ({ ...missions.find((x) => x.id === p.id), have: p.have })).filter((x) => x.need)
    .sort((a, b) => b.have / b.need - a.have / a.need)[0];

  return { nextMission, quay: () => quay, perks: () => perks, medals: () => medals, goodName, projectList: () => projects, balance, load, refresh, loadMedals, wire, roundEndScreen, screens: { hara: haraScreen, projects: projectsScreen, store: storeScreen, harbor: harborScreen, wallet: walletScreen, bank: bankScreen, badges: badgesScreen } };
}
