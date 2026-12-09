// Адрес сервера Coupang Partners.
// "/api" — если сайт развёрнут на Cloudflare Pages вместе с папкой functions/ (рекомендуется).
// "https://coupang-ru-api.<имя>.workers.dev/api" — если API вынесен в отдельный Worker.
// "" — отключить Partners: кнопки будут открывать обычный поиск Coupang.
window.COUPANG_API = "/api";
