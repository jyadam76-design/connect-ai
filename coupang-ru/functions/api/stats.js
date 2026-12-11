// Cloudflare Pages Function: GET /api/stats — сводка для владельца (нужен ADMIN_KEY)
import { handleStats } from "../../server/analytics.js";
export const onRequestGet = ({ request, env }) => handleStats(request, env);
