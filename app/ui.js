// Small shared pieces: formatting, icons, sounds, toasts and the robbery effects.
import { SUPABASE_URL } from "./config.js";

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const fmt = (n) => Number(n).toLocaleString("en-US");
export const left = (iso) => Math.max(0, Math.ceil((new Date(iso || 0) - Date.now()) / 1000));
// mm:ss, or h:mm:ss from an hour up (the game day lasts 6 hours)
export const clock = (s) => (s >= 3600 ? Math.floor(s / 3600) + ":" + String(Math.floor((s % 3600) / 60)).padStart(2, "0") : String(Math.floor(s / 60)).padStart(2, "0")) + ":" + String(s % 60).padStart(2, "0");

const CLASS_ART = { "الحرامي": "thief", "البلطجي": "bully", "التاجر": "merchant", "المخلّص": "fixer" };
// extra portraits a player can pick instead of the character's own
export const FACES = { boss: "المعلّم", hood: "ابن الليل", hat: "أبو برنيطة", cap: "الكابتن", sharp: "القنّاص", pasha: "الباشا", legend: "كبير البلد" };
// a player's picture: their own upload ("p/..."), one of the drawn portraits, or their character's
export const face = (cls, female, avatar) => (avatar?.startsWith("p/") ? `${SUPABASE_URL}/storage/v1/object/public/avatars/${encodeURI(avatar.slice(2))}`
  : FACES[avatar] ? `art/face-${avatar}.jpg` : `art/avatar-${CLASS_ART[cls] || "thief"}-${female ? "f" : "m"}.jpg`);

/* countries a player can pick; flags are drawn by flag-icons (MIT) because Windows has no flag emoji */
export const COUNTRIES = { EG: "مصر", SA: "السعودية", AE: "الإمارات", KW: "الكويت", QA: "قطر", BH: "البحرين", OM: "عُمان", JO: "الأردن", PS: "فلسطين", LB: "لبنان",
  SY: "سوريا", IQ: "العراق", YE: "اليمن", LY: "ليبيا", TN: "تونس", DZ: "الجزائر", MA: "المغرب", SD: "السودان", MR: "موريتانيا", SO: "الصومال",
  DJ: "جيبوتي", KM: "جزر القمر", TR: "تركيا", DE: "ألمانيا", FR: "فرنسا", IT: "إيطاليا", GB: "بريطانيا", US: "أمريكا", CA: "كندا" };
export const flag = (code) => (COUNTRIES[code] ? `<span class="fi fi-${code.toLowerCase()}" role="img" aria-label="${COUNTRIES[code]}" title="${COUNTRIES[code]}"></span>` : "");

/* animated names: looks only, drawn with CSS so Arabic letters stay joined */
export const EFFECTS = { gold: "دهب المعلّم", neon: "نيون الحارة", lantern: "فانوس", spark: "شرارة الورشة", siren: "سارينة", cash: "رزمة", crown: "تاج البطل", bandit: "وش الليل" };
// the first three of the last finished round wear a frame and a title until the next one ends, one set for each board
const TITLES = { overall: ["البطل", "الوصيف", "التالت"], scam: ["كبير النصابين", "الحريف", "إيده خفيفة"] };
let winners = {};
export const setWinners = (medals) => {
  const board = medals.filter((m) => m.kind in TITLES && m.rank <= 5), last = Math.max(0, ...board.map((m) => m.round_no));
  winners = {};
  for (const m of board) if (m.round_no === last) (winners[m.name] ||= {})[m.kind] = m.rank;
};
export const placeOf = (name, kind = "overall") => winners[name]?.[kind] || 0;
export const nameTag = (name, effect) => {
  const worn = Object.entries(winners[name] || {}).filter(([, rank]) => rank <= 3);
  return `<span class="nm${EFFECTS[effect] ? " fx-" + effect : ""}${worn.map(([kind, rank]) => ` win-${kind}-${rank}`).join("")}">${esc(name)}</span>${worn
    .map(([kind, rank]) => `<i class="win-title ${kind}-${rank}">${TITLES[kind][rank - 1]}</i>`).join("")}`;
};

/* icons come from Lucide (ISC); if it fails to load the page simply has no icons */
export const icon = (name) => `<i data-lucide="${name}" aria-hidden="true"></i>`;
export const drawIcons = () => window.lucide?.createIcons();

/* sounds: recorded files, only after the player has tapped something */
let soundOn = true;
try { soundOn = localStorage.getItem("capo-sound") !== "off"; } catch { /* private window */ }
export const soundEnabled = () => soundOn;
export function toggleSound() {
  soundOn = !soundOn;
  try { localStorage.setItem("capo-sound", soundOn ? "on" : "off"); } catch { /* private window */ }
}
// Web Audio: phones block a new <audio> that starts after a server answer, but once a tap has woken this
// context every later sound plays. Every tap wakes it again, because phones put it to sleep in the background
const SOUND_FILES = ["cash", "heartbeat", "hit", "intro", "jail-door", "join", "notify", "suspense", "fight", "camera", "typing", "fail"];
let ctx = null, waiting = [];
const buffers = {};
function load(name) {
  return (buffers[name] ||= fetch(`sfx/${name}.mp3`)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("no sound file"))))
    .then((data) => new Promise((ok, no) => ctx.decodeAudioData(data, ok, no)))
    .catch(() => { delete buffers[name]; return null; }));
}
function audio() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!ctx && Context) {
    ctx = new Context();
    SOUND_FILES.forEach(load);
  }
  return ctx;
}
async function play(name, volume) {
  const buffer = await load(name);
  if (!buffer) return;
  const source = ctx.createBufferSource(), gain = ctx.createGain();
  source.buffer = buffer;
  gain.gain.value = volume;
  source.connect(gain).connect(ctx.destination);
  source.start();
}
// sounds asked for while the context slept: play the ones still on time, drop the rest
function flush() {
  if (ctx?.state !== "running") return;
  const due = waiting.filter((w) => Date.now() <= w.until);
  waiting = [];
  due.forEach((w) => play(w.name, w.volume));
}
const wake = () => { if (soundOn && audio()) ctx.resume().then(flush).catch(() => {}); };
["pointerdown", "touchend", "click", "keydown"].forEach((type) => addEventListener(type, wake, { capture: true, passive: true }));

// patience: how long a sound may wait for the first tap before it is no longer worth playing
export function sfx(name, volume = 0.5, patience = 800) {
  if (!soundOn || !audio()) return;
  if (ctx.state === "running") return void play(name, volume);
  waiting.push({ name, volume, until: Date.now() + patience });
  ctx.resume().then(flush).catch(() => {});
}

export function failed(jailed) {
  sfx("fail", 0.7);
  if (jailed) setTimeout(() => sfx("jail-door"), 700);
}

export function toast(text, good = true) {
  const box = document.getElementById("toasts");
  const t = document.createElement("div");
  t.className = "toast" + (good ? "" : " bad");
  t.textContent = text;
  box.append(t);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => t.remove(), 3200);
}

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* the suspense card: the server has already decided by the time it opens the result */
export async function suspense(name, chance, request) {
  const fx = document.createElement("div");
  fx.className = "rob-fx";
  fx.setAttribute("role", "status");
  fx.innerHTML = `<div class="rf-card"><small>عملية واحدة</small><b>${esc(name)}</b><span class="rf-step">بنراقب المكان…</span>
    <div class="bar"><i></i></div><small>فرصتك ${chance}%</small></div>`;
  document.body.append(fx);
  const bar = fx.querySelector(".bar i"), step = fx.querySelector(".rf-step");
  const slow = !calm();
  if (slow) { sfx("suspense", 0.55); requestAnimationFrame(() => (bar.style.width = "100%")); }
  const timers = slow ? [setTimeout(() => (step.textContent = "دخلنا…"), 500), setTimeout(() => (step.textContent = "ثواني كمان…"), 950)] : [];
  try {
    const [result] = await Promise.all([request(), wait(slow ? 1400 : 0)]);
    return result;
  } finally {
    timers.forEach(clearTimeout);
    fx.remove();
  }
}

export function fireworks() {
  if (calm()) return;
  const colors = ["#F2C46B", "#6FBF94", "#5B8DB8", "#D0604B", "#B08ED8"];
  [[0.3, 0.35], [0.7, 0.28], [0.5, 0.5]].forEach(([px, py], burst) => setTimeout(() => {
    for (let i = 0; i < 24; i++) {
      const p = document.createElement("i");
      p.className = "spark";
      p.style.cssText = `left:${innerWidth * px}px;top:${innerHeight * py}px;background:${colors[(i + burst) % colors.length]}`;
      const angle = (i / 24) * 6.283, d = 60 + Math.random() * 110;
      p.style.setProperty("--x", Math.cos(angle) * d + "px");
      p.style.setProperty("--y", Math.sin(angle) * d + "px");
      document.body.append(p);
      setTimeout(() => p.remove(), 900);
    }
  }, burst * 220));
}

/* the opening scene, once per visit (per tab). A new visitor taps to enter, so the sound is allowed to play.
   A signed-in player gets the scene alone and goes in by themselves; if the browser holds the sound, it plays on their first tap */
export function intro(signedIn) {
  try {
    if (sessionStorage.getItem("capo-intro") === "1") return;
  } catch { /* private window */ }
  const box = document.createElement("div");
  box.className = "intro";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "The Capo");
  box.innerHTML = `<div class="in-bg"></div><div class="in-rays"></div><div class="in-box">
    <img class="in-logo" src="art/logo-square.jpg" alt="">
    <h1 class="in-title" dir="ltr">The Capo</h1><p class="in-tag">بلد المعلّمين مستنياك</p>
    <button class="big in-go">ادخل البلد</button><button class="in-skip">تخطّي</button></div>`;
  document.body.append(box);
  let closed = false;
  const close = (play) => {
    if (closed) return;
    closed = true;
    if (play) sfx("intro", 0.8);
    try { sessionStorage.setItem("capo-intro", "1"); } catch { /* private window */ }
    box.classList.add("out");
    setTimeout(() => box.remove(), play && !calm() ? 1100 : 300);
  };
  box.querySelector(".in-go").onclick = () => close(true);
  box.querySelector(".in-skip").onclick = () => close(false);
  box.querySelector(".in-go").focus({ preventScroll: true });
  // the answer comes well before the buttons fade in, so a signed-in player never sees them
  signedIn?.then((yes) => {
    if (!yes || closed) return;
    box.classList.add("auto");
    sfx("intro", 0.8, 10000);
    box.onclick = () => close(false); // a tap skips the wait
    setTimeout(() => close(false), 2800);
  });
}
