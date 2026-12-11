// Вариант для отдельного Cloudflare Worker (если сам сайт лежит, например, на GitHub Pages).
// В этом случае задайте ALLOWED_ORIGIN = адрес сайта и пропишите адрес Worker в config.js.
import { handleSearch, handleLink } from "./coupang.js";
import { handleLog, handleStats } from "./analytics.js";

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: {
        "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "",
        "Access-Control-Allow-Methods": "GET, POST",
        "Access-Control-Allow-Headers": "Content-Type, X-Admin-Key",
      } });
    }
    if (request.method === "POST" && pathname === "/api/log") return handleLog(request, env, ctx);
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
    if (pathname === "/api/search") return handleSearch(request, env, ctx);
    if (pathname === "/api/stats") return handleStats(request, env);
    if (pathname === "/api/link") return handleLink(request, env);
    return new Response("Not found", { status: 404 });
  },
};
