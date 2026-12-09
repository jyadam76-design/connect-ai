// Вариант для отдельного Cloudflare Worker (если сам сайт лежит, например, на GitHub Pages).
// В этом случае задайте ALLOWED_ORIGIN = адрес сайта и пропишите адрес Worker в config.js.
import { handleSearch, handleLink } from "./coupang.js";

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: {
        "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "",
        "Access-Control-Allow-Methods": "GET",
      } });
    }
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
    if (pathname === "/api/search") return handleSearch(request, env);
    if (pathname === "/api/link") return handleLink(request, env);
    return new Response("Not found", { status: 404 });
  },
};
