// Cloudflare Pages Function: POST /api/log — анонимные события из браузера
import { handleLog } from "../../server/analytics.js";
import { corsHeaders } from "../../server/coupang.js";
export const onRequestPost = ({ request, env, waitUntil }) => handleLog(request, env, { waitUntil });
// Предзапрос браузера для fetch() с другого сайта (sendBeacon обходится без него)
export const onRequestOptions = ({ request, env }) => new Response(null, { status: 204, headers: {
  ...corsHeaders(env, request), "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" } });
