// VideoSaver anonymous usage counters.
// Stores only: per-day counters, platform/version counters, and a salted hash of a device-derived id.
// Never stores IPs, video links, names or any other personal data.
// Secrets (set with `wrangler secret put`): STATS_KEY (secret path of the owner page), SALT (id hash salt).
import { DurableObject } from "cloudflare:workers";

const PLATFORMS = ["douyin", "kuaishou", "tiktok", "instagram"];
const TZ_MS = 3 * 3600 * 1000; // owner's day boundary: UTC+3 (Istanbul)
const dayOf = (ms) => new Date(ms + TZ_MS).toISOString().slice(0, 10);
const BOT = /bot|crawl|spider|preview|monitor|headless|facebookexternalhit|slurp/i;

async function sha(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export class Stats extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS counters(day TEXT, k TEXT, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day,k));
      CREATE TABLE IF NOT EXISTS users(h TEXT PRIMARY KEY, first TEXT);
      CREATE TABLE IF NOT EXISTS active(day TEXT, h TEXT, saves INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day,h));`);
    this.minute = 0;
    this.minuteN = 0;
  }
  bump(day, k) {
    this.sql.exec("INSERT INTO counters(day,k,n) VALUES(?,?,1) ON CONFLICT(day,k) DO UPDATE SET n=n+1", day, k);
  }
  // returns false when rate limited
  record(e, h, p, v, now) {
    const m = Math.floor(now / 60000);
    if (m !== this.minute) { this.minute = m; this.minuteN = 0; }
    if (++this.minuteN > 600) return false; // global brake: 600 events / minute
    const day = dayOf(now);
    if (e === "visit" || e === "dl") { this.bump(day, e); return true; }
    if (e !== "save") return true;
    if (h) {
      const row = this.sql.exec("SELECT saves FROM active WHERE day=? AND h=?", day, h).toArray()[0];
      if (row && row.saves >= 100) return false; // per-id brake: 100 saves / day
      this.sql.exec("INSERT INTO active(day,h,saves) VALUES(?,?,1) ON CONFLICT(day,h) DO UPDATE SET saves=saves+1", day, h);
      const ins = this.sql.exec("INSERT OR IGNORE INTO users(h,first) VALUES(?,?)", h, day);
      if (ins.rowsWritten > 0) this.bump(day, "new");
    }
    this.bump(day, "save");
    if (PLATFORMS.includes(p)) this.bump(day, "p:" + p);
    if (/^[0-9]{1,3}$/.test(v || "")) this.bump(day, "v:" + v);
    return true;
  }
  stats(now) {
    const today = dayOf(now);
    const days = [];
    for (let i = 29; i >= 0; i--) days.push(dayOf(now - i * 86400000));
    const range = (n) => (n === 0 ? ["0000-00-00", "9999-99-99"] : [days[30 - n], today]);
    const out = { updated: now, today, periods: {} };
    for (const [name, n] of [["today", 1], ["d7", 7], ["d30", 30], ["total", 0]]) {
      const [a, b] = range(n);
      const sums = {};
      for (const r of this.sql.exec("SELECT k, SUM(n) AS n FROM counters WHERE day>=? AND day<=? GROUP BY k", a, b)) sums[r.k] = r.n;
      const g = (k) => sums[k] || 0;
      const au = this.sql.exec("SELECT COUNT(DISTINCT h) AS c FROM active WHERE day>=? AND day<=?", a, b).one().c;
      const versions = {};
      for (const k of Object.keys(sums)) if (k.startsWith("v:")) versions[k.slice(2)] = sums[k];
      out.periods[name] = {
        visit: g("visit"), dl: g("dl"), save: g("save"), active: au, newUsers: g("new"),
        platforms: Object.fromEntries(PLATFORMS.map((x) => [x, g("p:" + x)])), versions,
      };
    }
    const byDay = {};
    for (const r of this.sql.exec("SELECT day,k,n FROM counters WHERE day>=?", days[0])) (byDay[r.day] ||= {})[r.k] = r.n;
    const dau = {};
    for (const r of this.sql.exec("SELECT day, COUNT(*) AS c FROM active WHERE day>=? GROUP BY day", days[0])) dau[r.day] = r.c;
    out.daily = days.map((d) => ({ day: d, visit: byDay[d]?.visit || 0, dl: byDay[d]?.dl || 0, save: byDay[d]?.save || 0, active: dau[d] || 0 }));
    return out;
  }
  wipe() {
    for (const t of ["counters", "users", "active"]) this.sql.exec("DELETE FROM " + t);
  }
}

const NOCACHE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const stub = env.STATS.get(env.STATS.idFromName("main"));
    if (url.pathname === "/p") {
      if (req.method === "OPTIONS")
        return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Max-Age": "86400" } });
      const cors = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };
      const q = url.searchParams;
      const e = q.get("e");
      if (!["visit", "dl", "save"].includes(e)) return new Response(null, { status: 400, headers: cors });
      // Per-IP limit via the Workers rate limiter (key is held in memory only, never stored)
      const ip = req.headers.get("cf-connecting-ip") || "x";
      const { success } = await env.RL.limit({ key: ip });
      if (!success) return new Response(null, { status: 429, headers: cors });
      if (e !== "save" && BOT.test(req.headers.get("user-agent") || "")) return new Response(null, { status: 204, headers: cors });
      const id = q.get("i") || "";
      const h = /^[0-9a-zA-Z]{16,128}$/.test(id) ? (await sha(env.SALT + "|" + id)).slice(0, 24) : "";
      const ok = await stub.record(e, h, (q.get("p") || "").toLowerCase(), q.get("v") || "", Date.now());
      return new Response(null, { status: ok ? 204 : 429, headers: cors });
    }
    const m = url.pathname.match(/^\/s\/([^/]+)(\/data\.json|\/wipe)?\/?$/);
    if (m && env.STATS_KEY && m[1] === env.STATS_KEY) {
      if (m[2] === "/wipe") { // owner-only reset (POST), used to clear test data
        if (req.method !== "POST") return new Response("POST only", { status: 405, headers: NOCACHE });
        await stub.wipe();
        return new Response("ok", { headers: NOCACHE });
      }
      if (m[2]) {
        const data = await stub.stats(Date.now());
        return new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json", ...NOCACHE } });
      }
      return new Response(PAGE, { headers: { "Content-Type": "text/html; charset=utf-8", ...NOCACHE } });
    }
    return new Response("Not found", { status: 404, headers: NOCACHE });
  },
};

const PAGE = `<!DOCTYPE html>
<html lang="ug" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="apple-mobile-web-app-title" content="ستاتىستىكا">
<meta name="apple-mobile-web-app-capable" content="yes">
<link rel="icon" type="image/png" href="https://videosaver-8mu.pages.dev/icon.png">
<link rel="apple-touch-icon" href="https://videosaver-8mu.pages.dev/icon.png">
<title>ئىشلىتىش ستاتىستىكىسى</title>
<style>
  body { font-family: system-ui, "Segoe UI", "Noto Sans Arabic", "Noto Naskh Arabic", sans-serif; background:#f6f1e8; color:#3b2f25; margin:0; padding:2rem 1.1rem 3rem; line-height:1.7; font-weight:300; }
  main { max-width: 34rem; margin: 0 auto; }
  .head { display:flex; align-items:center; gap:.7rem; margin:0 0 .2rem; }
  .head h1 { margin:0; }
  .logo { width:2.4rem; height:2.4rem; border-radius:.55rem; display:block; flex:0 0 auto; box-shadow:0 3px 8px rgba(59,47,37,.14); }
  h1 { font-size:1.3rem; font-weight:500; }
  h2 { font-size:1rem; font-weight:500; margin:2rem 0 .6rem; color:#5b3a7a; }
  .sub { font-size:.85rem; color:rgba(59,47,37,.65); margin:0 0 1.2rem; }
  table { width:100%; border-collapse:collapse; font-variant-numeric: tabular-nums; }
  th, td { padding:.5rem .35rem; text-align:center; border-bottom:1px solid rgba(59,47,37,.12); font-size:.95rem; }
  th { font-weight:400; font-size:.82rem; color:rgba(59,47,37,.7); }
  th:first-child, td:first-child { text-align:start; width:34%; font-weight:400; }
  td { direction:ltr; }
  td:first-child { direction:rtl; }
  td.total, th.total { background:rgba(91,58,122,.06); }
  .note { font-size:.8rem; color:rgba(59,47,37,.6); margin:.6rem 0 0; }
  .chart { direction:ltr; display:flex; align-items:flex-end; gap:3px; height:84px; margin-top:.6rem; }
  .chart i { flex:1; background:#5b3a7a; opacity:.8; border-radius:2px 2px 0 0; min-height:1px; }
  .chart i.z { background:rgba(59,47,37,.18); opacity:1; }
  .legend { display:flex; justify-content:space-between; direction:ltr; font-size:.75rem; color:rgba(59,47,37,.55); margin-top:.25rem; }
  #err { color:#a33; }
</style>
</head>
<body>
<main>
  <div class="head">
    <img class="logo" src="https://videosaver-8mu.pages.dev/icon.png" width="1024" height="1024" alt="">
    <h1>ئىشلىتىش ستاتىستىكىسى</h1>
  </div>
  <p class="sub" id="upd">...</p>
  <p id="err"></p>
  <div id="app"></div>
</main>
<script>
const N = (n) => Number(n).toLocaleString("en-US");
const P = [["today","بۈگۈن"],["d7","7 كۈن"],["d30","30 كۈن"],["total","ئومۇمىي"]];
const PL = [["douyin","دويىن"],["kuaishou","كۇۋەيشو"],["tiktok","تىكتوك"],["instagram","ئىنستاگرام"]];
function table(rows) {
  let h = "<table><tr><th></th>" + P.map((p) => "<th" + (p[0] === "total" ? ' class="total"' : "") + ">" + p[1] + "</th>").join("") + "</tr>";
  for (const [label, f] of rows) h += "<tr><td>" + label + "</td>" + P.map((p) => "<td" + (p[0] === "total" ? ' class="total"' : "") + ">" + N(f(p[0])) + "</td>").join("") + "</tr>";
  return h + "</table>";
}
function chart(d, key) {
  const max = Math.max(1, ...d.map((x) => x[key]));
  return '<div class="chart">' + d.map((x) => '<i class="' + (x[key] ? "" : "z") + '" style="height:' + Math.max(1, Math.round((x[key] / max) * 100)) + '%" title="' + x.day + ": " + x[key] + '"></i>').join("") + '</div><div class="legend"><span>' + d[0].day.slice(5) + "</span><span>" + d[d.length - 1].day.slice(5) + "</span></div>";
}
fetch(location.pathname.replace(/\\/$/, "") + "/data.json", { cache: "no-store" }).then((r) => r.json()).then((s) => {
  const p = s.periods;
  const vers = [...new Set(P.flatMap((x) => Object.keys(p[x[0]].versions)))].sort((a, b) => b - a);
  document.getElementById("upd").textContent = s.today + " · UTC+3";
  document.getElementById("app").innerHTML =
    "<h2>ئومۇمىي ئەھۋال</h2>" +
    table([
      ["بەت زىيارەتلىرى", (k) => p[k].visit],
      ["چۈشۈرۈشلەر", (k) => p[k].dl],
      ["چۈشۈرۈشلەر", (k) => p[k].save],
      ["ئاكتىپ ئىشلەتكۈچى", (k) => p[k].active],
      ["يېڭى ئىشلەتكۈچى", (k) => p[k].newUsers],
    ]) +
    '<p class="note">«بۈگۈن» دىكى ئاكتىپ ئىشلەتكۈچى سانى كۈندىلىك ئاكتىپ ئىشلەتكۈچى سانىدۇر. ئىشلەتكۈچى كۆپ قېتىم چۈشۈرسىمۇ بىرلا ھېسابلىنىدۇ.</p>' +
    "<h2>سۇپا بويىچە چۈشۈرۈش</h2>" + table(PL.map((x) => [x[1], (k) => p[k].platforms[x[0]]])) +
    "<h2>ئاخىرقى 30 كۈندىكى چۈشۈرۈش</h2>" + chart(s.daily, "save") +
    "<h2>ئاخىرقى 30 كۈندىكى ئاكتىپ ئىشلەتكۈچى</h2>" + chart(s.daily, "active") +
    (vers.length ? "<h2>نەشرى بويىچە چۈشۈرۈش</h2>" + table(vers.map((v) => [v, (k) => p[k].versions[v] || 0])) : "");
}).catch(() => { document.getElementById("err").textContent = "!"; });
</script>
</body>
</html>`;
