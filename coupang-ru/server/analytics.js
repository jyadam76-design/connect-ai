// Анонимная аналитика поиска (Cloudflare D1, привязка с именем DB).
// Не храним IP, cookie и идентификаторы пользователя — только запрос, результат и страну.
//
// Таблица events, поле type:
//   search          — запрос к /api/search (сервер), status: ok | empty | degraded | error
//   click           — нажатие на ссылку Coupang (браузер), kind: product | search | app
//   translate_fail  — перевод не удался в браузере, запрос до Coupang не дошёл
//   api_fail        — браузер не смог связаться с сервером (сеть, таймаут)

const RETENTION_DAYS = 180;
const MAX_TEXT = 100;
let schemaReady = false;

async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      type TEXT NOT NULL,
      ru TEXT, ko TEXT, src TEXT, status TEXT, kind TEXT,
      results INTEGER, product_id TEXT, country TEXT, detail TEXT)`),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts)"),
  ]);
  schemaReady = true;
}

const clip = (s) => (typeof s === "string" && s.trim() ? s.trim().slice(0, MAX_TEXT) : null);
const country = (request) => request.cf?.country || request.headers.get("cf-ipcountry") || null;

export async function logEvent(env, request, e) {
  if (!env.DB) return;
  try {
    await ensureSchema(env.DB);
    await env.DB.prepare(
      "INSERT INTO events (ts, type, ru, ko, src, status, kind, results, product_id, country, detail) VALUES (?,?,?,?,?,?,?,?,?,?,?)"
    ).bind(
      Date.now(), e.type, clip(e.ru)?.toLowerCase() ?? null, clip(e.ko), clip(e.src), clip(e.status), clip(e.kind),
      Number.isInteger(e.results) ? e.results : null, e.productId != null ? String(e.productId).slice(0, 40) : null,
      country(request), clip(e.detail)
    ).run();
  } catch (err) {
    console.log("analytics write failed:", err.message);
  }
}

const CLIENT_TYPES = new Set(["click", "translate_fail", "api_fail"]);

// POST /api/log — события из браузера (navigator.sendBeacon).
export async function handleLog(request, env, ctx) {
  let body = null;
  try { body = JSON.parse(await request.text()); } catch {}
  if (!body || !CLIENT_TYPES.has(body.type)) return new Response(null, { status: 400 });
  const task = logEvent(env, request, {
    type: body.type, ru: body.ru, ko: body.ko, src: body.src, kind: body.kind,
    productId: body.productId, detail: body.detail,
  });
  ctx?.waitUntil ? ctx.waitUntil(task) : await task;
  return new Response(null, { status: 204 });
}

function sameSecret(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const KST = "(ts / 1000) + 32400"; // дни считаем по корейскому времени

// GET /api/stats?days=7  (заголовок X-Admin-Key: ADMIN_KEY)
export async function handleStats(request, env) {
  const json = (b, s = 200) => new Response(JSON.stringify(b), {
    status: s, headers: { "Content-Type": "application/json;charset=UTF-8", "Cache-Control": "no-store" } });
  if (!env.ADMIN_KEY) return json({ error: "admin_key_not_set" }, 503);
  if (!sameSecret(request.headers.get("X-Admin-Key") || "", env.ADMIN_KEY)) return json({ error: "unauthorized" }, 401);
  if (!env.DB) return json({ error: "db_not_bound" }, 503);

  const days = Math.min(Math.max(parseInt(new URL(request.url).searchParams.get("days")) || 7, 1), RETENTION_DAYS);
  const since = Date.now() - days * 86400000;
  const db = env.DB;
  await ensureSchema(db);
  await db.prepare("DELETE FROM events WHERE ts < ?").bind(Date.now() - RETENTION_DAYS * 86400000).run();

  const q = (sql, ...args) => db.prepare(sql).bind(since, ...args).all().then((r) => r.results);
  const [totals, statusRows, daily, topKo, topRu, clicks, failed, failedTranslate, countries, sources] = await Promise.all([
    q(`SELECT
         SUM(type='search') AS searches,
         COUNT(DISTINCT CASE WHEN type='search' THEN ko END) AS uniqueKeywords,
         SUM(type='click') AS clicks,
         SUM(type='translate_fail') AS translateFails,
         SUM(type='api_fail') AS apiFails
       FROM events WHERE ts >= ?`),
    q(`SELECT status, COUNT(*) AS n FROM events WHERE ts >= ? AND type='search' GROUP BY status ORDER BY n DESC`),
    q(`SELECT date(${KST}, 'unixepoch') AS day,
         SUM(type='search') AS searches, SUM(type='click') AS clicks,
         SUM(type='search' AND status IN ('error','degraded')) + SUM(type IN ('translate_fail','api_fail')) AS errors
       FROM events WHERE ts >= ? GROUP BY day ORDER BY day`),
    q(`SELECT ko, COUNT(*) AS n, MAX(ru) AS ruExample,
         SUM(status='empty') AS empty, SUM(status IN ('error','degraded')) AS errors, ROUND(AVG(results), 1) AS avgResults
       FROM events WHERE ts >= ? AND type='search' GROUP BY ko ORDER BY n DESC LIMIT 100`),
    q(`SELECT ru, MAX(ko) AS ko, COUNT(*) AS n
       FROM events WHERE ts >= ? AND type='search' AND ru IS NOT NULL GROUP BY ru ORDER BY n DESC LIMIT 100`),
    q(`SELECT ko, COUNT(*) AS n, SUM(kind='product') AS product, SUM(kind='search') AS search, SUM(kind='app') AS app
       FROM events WHERE ts >= ? AND type='click' GROUP BY ko ORDER BY n DESC LIMIT 100`),
    q(`SELECT ko, MAX(ru) AS ru, status, COUNT(*) AS n, MAX(detail) AS detail, MAX(ts) AS lastTs
       FROM events WHERE ts >= ? AND type='search' AND status IN ('empty','error','degraded')
       GROUP BY ko, status ORDER BY n DESC LIMIT 100`),
    q(`SELECT ru, COUNT(*) AS n, MAX(detail) AS detail, MAX(ts) AS lastTs
       FROM events WHERE ts >= ? AND type IN ('translate_fail','api_fail') GROUP BY ru ORDER BY n DESC LIMIT 50`),
    q(`SELECT country, COUNT(*) AS n FROM events WHERE ts >= ? AND type='search' GROUP BY country ORDER BY n DESC LIMIT 20`),
    q(`SELECT src, COUNT(*) AS n FROM events WHERE ts >= ? AND type='search' GROUP BY src ORDER BY n DESC`),
  ]);
  return json({ days, totals: totals[0], statusRows, daily, topKo, topRu, clicks, failed, failedTranslate, countries, sources });
}
