// Coupang Partners Open API — сервер-посредник.
// Secret Key хранится только здесь (переменные окружения), браузер его никогда не видит.
//
// Переменные окружения:
//   COUPANG_ACCESS_KEY, COUPANG_SECRET_KEY  — ключи Partners Open API (обязательно)
//   COUPANG_SUB_ID     — subId канала для отчётов (необязательно, напр. "rusearch")
//   ALLOWED_ORIGINS    — другие сайты, которым можно вызывать API (через запятую). Приложение «Находка»
//                        (https://nakhodka-app.web.app) разрешено всегда. ALLOWED_ORIGIN — старое имя, тоже работает.
//   CACHE              — привязка KV namespace (необязательно; без неё кэш живёт в памяти)

import { logEvent } from "./analytics.js";

const HOST = "https://api-gateway.coupang.com";
const BASE = "/v2/providers/affiliate_open_api/apis/openapi/v1";
const SEARCH_TTL = 6 * 3600;      // результаты поиска храним 6 часов — экономим лимит API
const LINK_TTL = 7 * 24 * 3600;   // партнёрские ссылки почти не меняются
const MAX_KEYWORD = 50;

const memCache = new Map();

async function cacheGet(env, key) {
  if (env.CACHE) {
    const v = await env.CACHE.get(key, "json");
    if (v) return v;
  }
  const m = memCache.get(key);
  if (m && m.exp > Date.now()) return m.value;
  memCache.delete(key);
  return null;
}

async function cachePut(env, key, value, ttl) {
  memCache.set(key, { value, exp: Date.now() + ttl * 1000 });
  if (memCache.size > 500) memCache.delete(memCache.keys().next().value);
  if (env.CACHE) {
    try { await env.CACHE.put(key, JSON.stringify(value), { expirationTtl: ttl }); } catch {}
  }
}

// Дата подписи в формате yyMMddTHHmmssZ (UTC), напр. 261209T081530Z.
export function signedDate(d = new Date()) {
  return d.toISOString().slice(2, 19).replace(/[-:]/g, "") + "Z";
}

export async function sign(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function authorization(env, method, path, query = "", date = signedDate()) {
  const signature = await sign(env.COUPANG_SECRET_KEY, date + method + path + query);
  return `CEA algorithm=HmacSHA256, access-key=${env.COUPANG_ACCESS_KEY}, signed-date=${date}, signature=${signature}`;
}

async function callApi(env, method, path, query = "", body) {
  const url = HOST + path + (query ? "?" + query : "");
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: await authorization(env, method, path, query),
      "Content-Type": "application/json;charset=UTF-8",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || String(data.rCode) !== "0") {
    const err = new Error(`coupang ${res.status} ${data?.rCode ?? ""} ${data?.rMessage ?? ""}`.trim());
    err.status = res.status;
    throw err;
  }
  return data.data;
}

const searchPageUrl = (keyword) => `https://www.coupang.com/np/search?q=${encodeURIComponent(keyword)}`;

export async function deeplink(env, coupangUrl) {
  const key = "link:" + coupangUrl;
  const hit = await cacheGet(env, key);
  if (hit) return hit;
  const body = { coupangUrls: [coupangUrl] };
  if (env.COUPANG_SUB_ID) body.subId = env.COUPANG_SUB_ID;
  const data = await callApi(env, "POST", BASE + "/deeplink", "", body);
  const url = data?.[0]?.shortenUrl || data?.[0]?.landingUrl;
  if (!url) throw new Error("deeplink empty");
  await cachePut(env, key, url, LINK_TTL);
  return url;
}

export async function searchProducts(env, keyword, limit = 10) {
  const key = `search:${limit}:${keyword}`;
  const hit = await cacheGet(env, key);
  if (hit) return { ...hit, cached: true };
  let query = `keyword=${encodeURIComponent(keyword)}&limit=${limit}`;
  if (env.COUPANG_SUB_ID) query += `&subId=${encodeURIComponent(env.COUPANG_SUB_ID)}`;
  const data = await callApi(env, "GET", BASE + "/products/search", query);
  const result = {
    landingUrl: data?.landingUrl || null,
    products: (data?.productData || []).map((p) => ({
      id: p.productId,
      name: p.productName,
      price: p.productPrice,
      image: p.productImage,
      url: p.productUrl,
      rocket: !!p.isRocket,
      freeShipping: !!p.isFreeShipping,
    })),
  };
  await cachePut(env, key, result, SEARCH_TTL);
  return { ...result, cached: false };
}

// ---------- HTTP-обработчики ----------

const DEFAULT_ORIGINS = ["https://nakhodka-app.web.app", "https://nakhodka-app.firebaseapp.com"];

// CORS: отвечаем разрешённым сайтам их же адресом (браузер иначе не отдаст ответ чужому сайту).
export function corsHeaders(env, request) {
  const origin = request?.headers.get("Origin");
  if (!origin) return {};
  const allowed = [...DEFAULT_ORIGINS, ...`${env.ALLOWED_ORIGINS || ""},${env.ALLOWED_ORIGIN || ""}`.split(",")]
    .map((x) => x.trim().replace(/\/$/, "")).filter(Boolean);
  return allowed.includes(origin) ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
}

function json(env, body, status = 200, request) {
  const headers = { "Content-Type": "application/json;charset=UTF-8", "Cache-Control": "no-store", ...corsHeaders(env, request) };
  return new Response(JSON.stringify(body), { status, headers });
}

function readKeyword(request) {
  const q = (new URL(request.url).searchParams.get("q") || "").replace(/\s+/g, " ").trim();
  return q && q.length <= MAX_KEYWORD ? q : null;
}

const configured = (env) => !!(env.COUPANG_ACCESS_KEY && env.COUPANG_SECRET_KEY);

// GET /api/search?q=기저귀&ru=подгузники&src=google → { products: [...], link }
// Если поиск недоступен (лимит), всё равно отдаём партнёрскую ссылку на страницу поиска.
// Каждый запрос записывается в аналитику с итогом: ok | empty | degraded | error.
export async function handleSearch(request, env, ctx) {
  if (!configured(env)) return json(env, { error: "not_configured" }, 503, request);
  const q = readKeyword(request);
  if (!q) return json(env, { error: "bad_keyword" }, 400, request);
  const params = new URL(request.url).searchParams;
  const log = (status, results, detail) => {
    const task = logEvent(env, request, { type: "search", app: params.get("app"), ko: q, ru: params.get("ru"), src: params.get("src"), status, results, detail });
    if (ctx?.waitUntil) ctx.waitUntil(task);
    return task;
  };
  try {
    const r = await searchProducts(env, q);
    const link = r.landingUrl || (await deeplink(env, searchPageUrl(q)));
    log(r.products.length ? "ok" : "empty", r.products.length, r.cached ? "cached" : null);
    return json(env, { products: r.products, link, cached: r.cached }, 200, request);
  } catch (e) {
    console.log("search failed:", e.message);
    try {
      const link = await deeplink(env, searchPageUrl(q));
      log("degraded", null, e.message);
      return json(env, { products: [], link, degraded: true }, 200, request);
    } catch (e2) {
      console.log("deeplink failed:", e2.message);
      log("error", null, `${e.message} / ${e2.message}`);
      return json(env, { error: "upstream" }, 502, request);
    }
  }
}

// GET /api/link?q=기저귀 → { link } — только партнёрская ссылка, без списка товаров.
export async function handleLink(request, env) {
  if (!configured(env)) return json(env, { error: "not_configured" }, 503, request);
  const q = readKeyword(request);
  if (!q) return json(env, { error: "bad_keyword" }, 400, request);
  try {
    return json(env, { link: await deeplink(env, searchPageUrl(q)) }, 200, request);
  } catch (e) {
    console.log("deeplink failed:", e.message);
    return json(env, { error: "upstream" }, 502, request);
  }
}
