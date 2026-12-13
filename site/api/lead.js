// GENERATED from server/ by scripts/build_api.mjs — edit the sources, then run `npm run build:api`.
//#region server/http.ts
const USER_MESSAGES = {
	not_configured: "Ассистент ещё не подключён к языковой модели. Каталог и форма заявки на сайте работают как обычно.",
	rate_limited: "Слишком много запросов подряд. Подождите минуту и повторите.",
	bad_request: "Не удалось обработать сообщение. Сократите его и попробуйте ещё раз.",
	provider: "Языковая модель сейчас недоступна. Попробуйте ещё раз чуть позже.",
	unavailable: "Языковая модель не отвечает. Если это локальный запуск — проверьте, что Ollama запущен, и повторите.",
	timeout: "Ответ занял слишком много времени. Попробуйте повторить запрос.",
	forbidden: "Запрос отклонён."
};
const STATUS = {
	not_configured: 503,
	rate_limited: 429,
	bad_request: 400,
	provider: 502,
	unavailable: 503,
	timeout: 504,
	forbidden: 403
};
function errorResponse(code, headers = {}) {
	return Response.json({
		error: code,
		message: USER_MESSAGES[code]
	}, {
		status: STATUS[code],
		headers: {
			"Cache-Control": "no-store",
			...headers
		}
	});
}
/**
* The assistant is same-origin only: browsers of other sites are turned away. This stops
* cross-site use from a visitor's browser; it is not abuse protection — a script can omit
* these headers, and for it only the limits below (and the provider's spend cap) apply.
*/
function originAllowed(request) {
	const site = request.headers.get("sec-fetch-site");
	if (site && site !== "same-origin") return false;
	const origin = request.headers.get("origin");
	if (!origin) return true;
	const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
	try {
		return new URL(origin).host === host;
	} catch {
		return false;
	}
}
/**
* Fixed-window limiter kept in the function instance's memory. It slows down a single
* abusive client per warm instance; it is not a global quota (that needs a shared store).
*/
function createRateLimiter(max, windowMs, now = Date.now) {
	const hits = /* @__PURE__ */ new Map();
	return (key) => {
		const t = now();
		if (hits.size > 5e3) {
			for (const [k, v] of hits) if (v.reset <= t) hits.delete(k);
			for (const k of hits.keys()) {
				if (hits.size <= 4e3) break;
				hits.delete(k);
			}
		}
		const cur = hits.get(key);
		if (!cur || cur.reset <= t) {
			hits.set(key, {
				n: 1,
				reset: t + windowMs
			});
			return {
				ok: true,
				retryAfter: 0
			};
		}
		cur.n++;
		return {
			ok: cur.n <= max,
			retryAfter: Math.ceil((cur.reset - t) / 1e3)
		};
	};
}
const clientKey = (request) => request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
//#endregion
//#region server/lead.ts
const MAX_BODY_BYTES = 4e4;
/** Telegram takes up to 4096 characters in one message */
const MESSAGE_CHARS = 4e3;
const perHour = createRateLimiter(8, 36e5);
const perDay = createRateLimiter(30, 864e5);
const runtimeEnv = () => globalThis.process?.env ?? {};
const failed = (status, message) => Response.json({
	error: "not_sent",
	message
}, {
	status,
	headers: { "Cache-Control": "no-store" }
});
const NOT_SENT = "Заявка не отправилась. Позвоните нам или скопируйте текст заявки.";
const clean = (v, max) => typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max) : "";
/** The request as the server accepts it, or the reason it is refused. */
function readLead(body) {
	if (!body || typeof body !== "object") return "no body";
	const b = body;
	if (clean(b.website, 200)) return "honeypot";
	const name = clean(b.name, 120);
	const phone = clean(b.phone, 40);
	if (!name) return "name";
	if (phone.replace(/\D/g, "").length < 10) return "phone";
	const items = [];
	if (Array.isArray(b.items)) for (const raw of b.items.slice(0, 200)) {
		if (!raw || typeof raw !== "object") continue;
		const r = raw;
		const mark = clean(r.mark, 60);
		const quantity = typeof r.quantity === "number" && Number.isFinite(r.quantity) && r.quantity > 0 ? Math.min(r.quantity, 1e7) : 0;
		if (!mark || !quantity) continue;
		items.push({
			mark,
			quantity,
			...clean(r.name, 160) ? { name: clean(r.name, 160) } : {},
			...clean(r.unit, 12) ? { unit: clean(r.unit, 12) } : {}
		});
	}
	const lead = {
		name,
		phone,
		items
	};
	for (const [key, max] of [
		["company", 160],
		["email", 120],
		["message", 6e3],
		["source", 20],
		["page", 300]
	]) {
		const v = clean(b[key], max);
		if (v) lead[key] = v;
	}
	return lead;
}
/** The message the sales department reads. Plain text: nothing the visitor wrote is parsed as markup. */
function formatLead(lead, site, now = /* @__PURE__ */ new Date()) {
	const when = now.toLocaleString("ru-RU", {
		timeZone: "Asia/Almaty",
		day: "2-digit",
		month: "2-digit",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit"
	});
	const lines = [
		`Заявка с сайта ${site}${lead.source === "assistant" ? " (через ассистента)" : ""}`,
		when,
		"",
		`Имя: ${lead.name}`,
		`Телефон: ${lead.phone}`
	];
	if (lead.company) lines.push(`Компания: ${lead.company}`);
	if (lead.email) lines.push(`E-mail: ${lead.email}`);
	if (lead.items?.length) {
		lines.push("", `Позиции (${lead.items.length}):`);
		lead.items.forEach((it, i) => lines.push(`${i + 1}. ${it.mark}${it.name ? ` — ${it.name}` : ""} — ${it.quantity} ${it.unit ?? "шт"}`));
	}
	if (lead.message) lines.push("", lead.message);
	if (lead.page) lines.push("", `Страница: ${lead.page}`);
	return lines.join("\n");
}
/** Long requests go out as several messages, cut at line ends. */
function chunks(text, size = MESSAGE_CHARS) {
	const out = [];
	let current = "";
	for (const line of text.split("\n")) for (let piece = line;;) {
		const head = piece.slice(0, size);
		if (current && current.length + 1 + head.length > size) {
			out.push(current);
			current = "";
		}
		current = current ? `${current}\n${head}` : head;
		piece = piece.slice(size);
		if (!piece) break;
	}
	if (current) out.push(current);
	return out;
}
function leadConfig(env) {
	const token = env.TELEGRAM_BOT_TOKEN?.trim() || null;
	const chat = env.TELEGRAM_CHAT_ID?.trim() || null;
	return {
		configured: !!token && !!chat,
		token,
		chat,
		site: env.LEAD_SITE?.trim() || "Энергоконструкция"
	};
}
async function handleLead(request, deps = {}) {
	const config = leadConfig(deps.env ?? runtimeEnv());
	if (request.method === "GET") return Response.json({ configured: config.configured }, { headers: { "Cache-Control": "no-store" } });
	if (request.method !== "POST") return new Response(null, {
		status: 405,
		headers: { Allow: "GET, POST" }
	});
	if (!originAllowed(request)) return errorResponse("forbidden");
	if (!config.configured) return failed(503, NOT_SENT);
	const key = clientKey(request);
	for (const limit of deps.limit ? [deps.limit] : [perHour, perDay]) {
		const r = limit(key);
		if (!r.ok) return errorResponse("rate_limited", { "Retry-After": String(r.retryAfter) });
	}
	const raw = await request.text();
	if (raw.length > MAX_BODY_BYTES) return errorResponse("bad_request");
	let body;
	try {
		body = JSON.parse(raw);
	} catch {
		return errorResponse("bad_request");
	}
	const lead = readLead(body);
	if (lead === "honeypot") return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
	if (typeof lead === "string") return Response.json({
		error: "bad_request",
		field: lead
	}, {
		status: 400,
		headers: { "Cache-Control": "no-store" }
	});
	const doFetch = deps.fetch ?? fetch;
	try {
		for (const text of chunks(formatLead(lead, config.site))) {
			const res = await doFetch(`https://api.telegram.org/bot${config.token}/sendMessage`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					chat_id: config.chat,
					text,
					link_preview_options: { is_disabled: true }
				}),
				signal: AbortSignal.timeout(1e4),
				redirect: "error"
			});
			if (!res.ok) {
				console.log(JSON.stringify({
					evt: "lead_failed",
					status: res.status
				}));
				return failed(502, NOT_SENT);
			}
		}
	} catch {
		console.log(JSON.stringify({
			evt: "lead_failed",
			status: 0
		}));
		return failed(502, NOT_SENT);
	}
	console.log(JSON.stringify({
		evt: "lead_sent",
		source: lead.source ?? "form",
		items: lead.items?.length ?? 0
	}));
	return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
//#endregion
//#region server/lead-entry.ts
/** Vercel Function entry: requests for a quote to the sales department (see lead.ts). */
var lead_entry_default = { fetch: (request) => handleLead(request) };
//#endregion
export { lead_entry_default as default };
