// Everything the game asks the server for. The server decides every result; this file only asks.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

const db = createClient(SUPABASE_URL, SUPABASE_KEY);
const here = () => location.origin + location.pathname;

async function take(request) {
  const { data, error } = await request;
  if (!error) return data;
  // our own functions raise Arabic messages (code P0001); anything else gets one plain sentence
  throw new Error(error.code === "P0001" ? error.message : "حصلت مشكلة في الاتصال. جرّب تاني.");
}

export const api = {
  async session() { return (await db.auth.getSession()).data.session; },
  onAuth(fn) { db.auth.onAuthStateChange((event) => { if (event === "SIGNED_IN" || event === "SIGNED_OUT") setTimeout(fn, 0); }); },
  async google() {
    const { error } = await db.auth.signInWithOAuth({ provider: "google", options: { redirectTo: here() } });
    if (error) throw new Error("الدخول بجوجل لسه مش متظبط.");
  },
  async emailLink(email) {
    const { error } = await db.auth.signInWithOtp({ email, options: { emailRedirectTo: here() } });
    if (error) throw new Error("معرفناش نبعت اللينك. اتأكد من الإيميل وجرّب بعد شوية.");
  },
  signOut: () => db.auth.signOut(),

  profile: (id) => take(db.from("profiles").select("*").eq("id", id).maybeSingle()),
  rounds: () => take(db.from("rounds").select("*").order("no", { ascending: false }).limit(1)),
  missions: () => take(db.from("missions").select("*").order("chapter").order("part")),
  myMissions: () => take(db.rpc("my_missions")),
  claimMission: (id) => take(db.rpc("claim_mission", { p_id: id })),
  events: () => take(db.from("events_catalog").select("*")),
  roundDays: (no) => take(db.from("round_days").select("day,event,special_op").eq("round_no", no).order("day")),
  dailyTasks: () => take(db.from("daily_tasks").select("*")),
  myDaily: () => take(db.rpc("my_daily")),
  claimDaily: (id) => take(db.rpc("claim_daily", { p_task: id })),
  gear: () => take(db.from("gear").select("*")),
  myGear: () => take(db.from("player_gear").select("gear_id")),
  buyGear: (id) => take(db.rpc("buy_gear", { p_id: id })),
  useGear: (id) => take(db.rpc("use_gear", { p_id: id })),
  exercises: () => take(db.from("exercises").select("*").order("id")),
  train: (id, times) => take(db.rpc("train", { p_exercise: id, p_times: times })),
  projects: () => take(db.from("projects").select("*").order("id")),
  myProjects: () => take(db.from("player_projects").select("project_id,qty")),
  buyProject: (id) => take(db.rpc("buy_project", { p_id: id })),
  collectProjects: () => take(db.rpc("collect_projects")),
  goods: () => take(db.from("goods").select("*").order("id")),
  market: () => take(db.rpc("market")),
  upgrades: () => take(db.rpc("my_upgrades")),
  startUpgrade: (item) => take(db.rpc("start_upgrade", { p_item: item })),
  finishUpgrade: () => take(db.rpc("finish_upgrade")),
  harbor: () => take(db.rpc("harbor")),
  wallet: () => take(db.rpc("my_wallet")),
  redeem: (code) => take(db.rpc("redeem_code", { p_code: code })),
  buyTip: () => take(db.rpc("buy_tip")),
  buyGoods: (id, qty) => take(db.rpc("buy_goods", { p_good: id, p_qty: qty })),
  sellGoods: (id) => take(db.rpc("sell_goods", { p_good: id })),
  bankPlans: () => take(db.from("bank_plans").select("*").order("id")),
  bankMove: (amount) => take(db.rpc("bank_move", { p_amount: amount })),
  invest: (plan, amount) => take(db.rpc("invest", { p_plan: plan, p_amount: amount })),
  collectInvestment: () => take(db.rpc("collect_investment")),
  haraMissions: () => take(db.from("hara_missions").select("*").order("id")),
  myHara: () => take(db.rpc("my_hara")),
  claimHara: (id) => take(db.rpc("claim_hara", { p_id: id })),
  heroes: () => take(db.rpc("heroes")),
  classPerks: () => take(db.from("class_perks").select("*")),
  achievements: () => take(db.from("achievements").select("*").order("id")),
  myAchievements: () => take(db.rpc("my_achievements")),
  medals: () => take(db.rpc("medals_list")),
  myPerks: () => take(db.rpc("my_perks")),
  setAvatar: (avatar) => take(db.rpc("set_avatar", { p_avatar: avatar })),
  // a new file every time (so no phone shows an old copy), then the older ones are removed
  async uploadPhoto(uid, blob) {
    const box = db.storage.from("avatars");
    const name = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("") + ".jpg";
    const { error } = await box.upload(`${uid}/${name}`, blob, { contentType: "image/jpeg", cacheControl: "31536000" });
    if (error) throw new Error("معرفناش نرفع الصورة. جرّب تاني بعد شوية.");
    let path;
    try { path = await take(db.rpc("set_photo", { p_file: name })); }
    catch (e) { await box.remove([`${uid}/${name}`]); throw e; }
    await this.removePhotos(uid, name);
    return path;
  },
  async removePhotos(uid, keep) {
    const box = db.storage.from("avatars");
    const { data } = await box.list(uid);
    const old = (data || []).filter((f) => f.name !== keep).map((f) => `${uid}/${f.name}`);
    if (old.length) await box.remove(old);
  },
  myRole: () => take(db.rpc("my_role")),
  modBoard: () => take(db.rpc("mod_board")),
  modReview: (photo, action) => take(db.rpc("mod_review", { p_photo: photo, p_action: action })),
  modUnban: (name) => take(db.rpc("mod_unban", { p_name: name })),
  modSet: (name, on) => take(db.rpc("mod_set", { p_name: name, p_on: on })),
  async deletePhoto(photo) {
    const { data, error } = await db.storage.from("avatars").remove([photo.slice(2)]);
    if (error || !data?.length) throw new Error("not removed");
  },
  reportPhoto: (name) => take(db.rpc("report_photo", { p_name: name })),
  profileOf: (name) => take(db.rpc("player_profile", { p_name: name })),
  rename: (name) => take(db.rpc("rename_player", { p_name: name })),
  updateAccount: (female, age, country) => take(db.rpc("update_account", { p_female: female, p_age: age, p_country: country })),
  setBio: (bio) => take(db.rpc("set_bio", { p_bio: bio })),
  setHideVisits: (hide) => take(db.rpc("set_hide_visits", { p_hide: hide })),
  resetAccount: () => take(db.rpc("reset_account")),
  moneyLog: () => take(db.from("money_log").select("reason,amount,created_at").order("id", { ascending: false }).limit(40)),
  signOutAll: () => db.auth.signOut({ scope: "global" }),
  levels: () => take(db.from("levels").select("*").order("level")),
  operations: () => take(db.from("operations").select("*").order("id")),
  menu: () => take(db.from("menu_items").select("*").order("id")),
  createPlayer: (name, cls, female, age, country) => take(db.rpc("create_player", { p_name: name, p_class: cls, p_female: female, p_age: age, p_country: country })),
  setDetails: (age, country) => take(db.rpc("set_details", { p_age: age, p_country: country })),
  state: () => take(db.rpc("my_state")),
  careerCounts: () => take(db.rpc("career_counts")),
  rob: (id) => take(db.rpc("rob", { p_operation: id })),
  robMany: (id, times) => take(db.rpc("rob_many", { p_operation: id, p_times: times })),
  order: (id) => take(db.rpc("order_item", { p_item: id })),
  fillUp: (id) => take(db.rpc("fill_up", { p_item: id })),
  fullRefill: () => take(db.rpc("full_refill")),
  refillInfo: () => take(db.rpc("refill_info")),
  bail: () => take(db.rpc("pay_bail")),
  setNameEffect: (effect) => take(db.rpc("set_name_effect", { p_effect: effect })),
  leaderboard: () => take(db.rpc("leaderboard")),
  topScammers: () => take(db.rpc("top_scammers")),
  rankings: (kind, country, cls, level, search) => take(db.rpc("rankings", { p_kind: kind, p_country: country, p_class: cls, p_level: level, p_search: search })),
  streetBoard: () => take(db.rpc("street_board")),
  botBoard: () => take(db.rpc("bot_board")),
  crewAccept: (heist, times) => take(db.rpc("crew_accept", { p_heist: heist, p_times: times })),
  crewLeave: (heist, times) => take(db.rpc("crew_leave", { p_heist: heist, p_times: times })),
  crewRun: (heist, times) => take(db.rpc("crew_run", { p_heist: heist, p_times: times })),
  crewJoin: (heist, times) => take(db.rpc("crew_join", { p_heist: heist, p_times: times })),
  crewQuit: () => take(db.rpc("crew_quit")),
  workshopBoard: () => take(db.rpc("workshop_board")),
  buyWorkshop: (id) => take(db.rpc("buy_workshop", { p_id: id })),
  collectWorkshop: (id) => take(db.rpc("collect_workshop", { p_id: id })),
  repairWorkshop: (id) => take(db.rpc("repair_workshop", { p_id: id })),
  upgradeWorkshop: (id) => take(db.rpc("upgrade_workshop", { p_id: id })),
  finishWorkshop: (id) => take(db.rpc("finish_workshop", { p_id: id })),
  gangBots: () => take(db.rpc("gang_bots")),
  streetSeen: () => take(db.rpc("street_seen")),
  streetJoin: (heist, times) => take(db.rpc("street_join", { p_heist: heist, p_times: times })),
  streetLeave: (heist, times) => take(db.rpc("street_leave", { p_heist: heist, p_times: times })),
  streetRun: (heist, times) => take(db.rpc("street_run", { p_heist: heist, p_times: times })),
  fights: (venue) => take(db.rpc("fights", { p_venue: venue })),
  fightsSeen: () => take(db.rpc("fights_seen")),
  fight: (name, venue) => take(db.rpc("fight", { p_name: name, p_venue: venue })),
  fightBot: (id) => take(db.rpc("fight_bot", { p_bot: id })),
  clinic: (full) => take(db.rpc("clinic", { p_full: full })),
  takeDigestive: () => take(db.rpc("take_digestive")),
  skipWait: () => take(db.rpc("skip_wait")),
  gangs: () => take(db.rpc("gangs_list")),
  gangWork: () => take(db.rpc("gang_work")),
  gangCenter: () => take(db.rpc("gang_center")),
  investPoints: (points) => take(db.rpc("invest_points", { p_points: points })),
  askShipment: () => take(db.rpc("ask_shipment")),
  takeShipment: () => take(db.rpc("take_shipment")),
  joinGangJob: () => take(db.rpc("join_gang_job")),
  leaveGangJob: () => take(db.rpc("leave_gang_job")),
  runGangJob: () => take(db.rpc("run_gang_job")),
  payMateBail: (name, fromVault) => take(db.rpc("pay_mate_bail", { p_name: name, p_from_vault: fromVault })),
  claimGangTask: (id) => take(db.rpc("claim_gang_task", { p_task: id })),
  myGang: () => take(db.rpc("my_gang")),
  createGang: (name, icon, color) => take(db.rpc("create_gang", { p_name: name, p_icon: icon, p_color: color })),
  askGang: (id) => take(db.rpc("ask_gang", { p_gang: id })),
  dropRequest: (id) => take(db.rpc("drop_request", { p_gang: id })),
  acceptInvite: (id) => take(db.rpc("accept_invite", { p_gang: id })),
  inviteToGang: (name) => take(db.rpc("invite_to_gang", { p_name: name })),
  answerAsk: (name, yes) => take(db.rpc("answer_ask", { p_name: name, p_yes: yes })),
  leaveGang: () => take(db.rpc("leave_gang")),
  kickMember: (name) => take(db.rpc("kick_member", { p_name: name })),
  setRightHand: (name, on) => take(db.rpc("set_right_hand", { p_name: name, p_on: on })),
  closeGang: () => take(db.rpc("close_gang")),
  gangMoney: (amount) => take(db.rpc("gang_money", { p_amount: amount })),
};
