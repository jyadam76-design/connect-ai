// Cloudflare Pages Function: POST /api/log — анонимные события из браузера
import { handleLog } from "../../server/analytics.js";
export const onRequestPost = ({ request, env, waitUntil }) => handleLog(request, env, { waitUntil });
