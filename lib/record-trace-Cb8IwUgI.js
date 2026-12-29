//#region src/record/record-trace.ts
/**
* src/record/record-trace.ts — the TraceV3 data model (plan record-replay-cdp,
* task_1_1).
*
* Pure data: no I/O, no clocks, no CDP. TraceV3 mirrors the step↔request
* shape validated upstream (Tencent/BrowserSkill#140 / PR#728):
*   steps[]    one per action-tool call   (tool/args/at/ok)
*   requests[] one per network request    (step_id/method/url/status/frame/at)
*
* The security contract lives HERE, not only at capture time: every URL that
* enters a TraceV3 goes through `redactUrl`, and `parseTrace` re-projects only
* the known fields — a hand-edited trace file cannot smuggle headers, bodies
* or cookie values back into the tool answer.
*/
const TRACE_VERSION = 3;
const TRACE_REQUEST_CAP = 1e3;
const TRACE_CHANNEL = "cdp-local";
const SENSITIVE_QUERY = /token|auth|key|sign|secret|password|passwd|pwd|sid|session|cookie|credential/i;
function safeDecode(value) {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}
/**
* Strip credential-bearing query parameters, userinfo and the fragment.
* The replacement is a constant (`REDACTED`), never a length-revealing mask.
*/
function redactUrl(raw) {
	const text = String(raw ?? "");
	if (text === "") return "";
	try {
		const url = new URL(text);
		let changed = false;
		for (const name of [...url.searchParams.keys()]) if (SENSITIVE_QUERY.test(safeDecode(name))) {
			url.searchParams.set(name, "REDACTED");
			changed = true;
		}
		if (url.username !== "" || url.password !== "") {
			url.username = "";
			url.password = "";
			changed = true;
		}
		if (url.hash !== "") {
			url.hash = "";
			changed = true;
		}
		return changed ? url.toString() : text;
	} catch {
		return text.replace(/([?&]([^=&#]+)=)[^&#]*/g, (whole, pair, key) => SENSITIVE_QUERY.test(safeDecode(key)) ? `${pair}REDACTED` : whole);
	}
}
function sanitizeRequest(entry) {
	const status = entry.status;
	return {
		step_id: typeof entry.step_id === "number" && Number.isFinite(entry.step_id) ? entry.step_id : null,
		method: String(entry.method ?? ""),
		url: redactUrl(entry.url),
		status: typeof status === "number" && Number.isFinite(status) ? status : null,
		frame: redactUrl(entry.frame ?? ""),
		at: Number.isFinite(entry.at) ? entry.at : 0
	};
}
function sanitizeStep(step) {
	const out = {
		step_id: step.step_id,
		tool: String(step.tool ?? ""),
		args: step.args && typeof step.args === "object" && !Array.isArray(step.args) ? step.args : {},
		at: Number.isFinite(step.at) ? step.at : 0,
		ok: step.ok === true
	};
	if (typeof step.error === "string" && step.error !== "") out.error = step.error;
	if (typeof step.frame === "string" && step.frame !== "") out.frame = redactUrl(step.frame);
	return out;
}
/**
* Bound the request buffer. The cap keeps the FIRST `cap` entries (chronological
* order) and reports every entry beyond it in `requests_dropped` — the caller
* may already have counted earlier drops.
*/
function capRequests(requests, dropped = 0, cap = TRACE_REQUEST_CAP) {
	const limit = Math.max(0, Math.floor(cap));
	const before = Math.max(0, Math.floor(dropped));
	return {
		requests: requests.slice(0, limit).map(sanitizeRequest),
		requests_dropped: before + Math.max(0, requests.length - limit)
	};
}
/**
* Attach `step_id` to every request: the most recent step at or before the
* request's timestamp. When the step recorded a frame URL, a candidate on the
* SAME frame wins (latest same-frame candidate at or before `at`); requests
* with no preceding step stay unmatched (`step_id: null`).
*/
function correlateRequests(steps, requests) {
	const ordered = [...steps].sort((a, b) => a.at - b.at || a.step_id - b.step_id);
	return requests.map((request) => {
		let sameFrame = null;
		let latest = null;
		for (const step of ordered) {
			if (step.at > request.at) break;
			latest = step;
			if (request.frame !== "" && step.frame !== void 0 && step.frame === request.frame) sameFrame = step;
		}
		const chosen = sameFrame ?? latest;
		return {
			...request,
			step_id: chosen === null ? null : chosen.step_id
		};
	});
}
/** Project to the known TraceV3 fields (drops anything else). */
function projectTrace(trace) {
	return {
		version: TRACE_VERSION,
		id: trace.id,
		started_at: trace.started_at,
		stopped_at: trace.stopped_at,
		channel: TRACE_CHANNEL,
		capture_network: trace.capture_network === true,
		steps: (Array.isArray(trace.steps) ? trace.steps : []).map(sanitizeStep),
		requests: (Array.isArray(trace.requests) ? trace.requests : []).map(sanitizeRequest),
		requests_dropped: Number.isFinite(trace.requests_dropped) ? Math.max(0, Math.floor(trace.requests_dropped)) : 0
	};
}
/** JSON text of a trace on disk (2-space indent, human-readable). */
function serializeTrace(trace) {
	return JSON.stringify(projectTrace(trace), null, 2);
}
function isRecord(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}
/**
* Parse and validate trace JSON text (or an already-parsed value). Malformed
* input is a structured error, never a guess; unknown fields are discarded by
* the projection.
*/
function parseTrace(raw) {
	let value = raw;
	if (typeof raw === "string") try {
		value = JSON.parse(raw);
	} catch {
		return {
			ok: false,
			error: "trace is not valid JSON"
		};
	}
	if (!isRecord(value)) return {
		ok: false,
		error: "trace must be a JSON object"
	};
	if (value.version !== TRACE_VERSION) return {
		ok: false,
		error: `unsupported trace version ${String(value.version)} (expected ${TRACE_VERSION})`
	};
	if (typeof value.id !== "string" || value.id === "") return {
		ok: false,
		error: "trace.id must be a non-empty string"
	};
	if (!Array.isArray(value.steps)) return {
		ok: false,
		error: "trace.steps must be an array"
	};
	if (!Array.isArray(value.requests)) return {
		ok: false,
		error: "trace.requests must be an array"
	};
	const steps = [];
	for (const item of value.steps) {
		if (!isRecord(item)) return {
			ok: false,
			error: "trace.steps entries must be objects"
		};
		if (typeof item.step_id !== "number" || typeof item.tool !== "string") return {
			ok: false,
			error: "trace.steps entries need a numeric step_id and a string tool"
		};
		if (!isRecord(item.args)) return {
			ok: false,
			error: "trace.steps entries need an args object"
		};
		steps.push(sanitizeStep({
			step_id: item.step_id,
			tool: item.tool,
			args: item.args,
			at: typeof item.at === "number" ? item.at : 0,
			ok: item.ok === true,
			...typeof item.error === "string" && item.error !== "" ? { error: item.error } : {},
			...typeof item.frame === "string" && item.frame !== "" ? { frame: item.frame } : {}
		}));
	}
	const requests = [];
	for (const item of value.requests) {
		if (!isRecord(item)) return {
			ok: false,
			error: "trace.requests entries must be objects"
		};
		if (typeof item.url !== "string" || typeof item.method !== "string") return {
			ok: false,
			error: "trace.requests entries need string method and url"
		};
		requests.push(sanitizeRequest({
			step_id: typeof item.step_id === "number" ? item.step_id : null,
			method: item.method,
			url: item.url,
			status: typeof item.status === "number" ? item.status : null,
			frame: typeof item.frame === "string" ? item.frame : "",
			at: typeof item.at === "number" ? item.at : 0
		}));
	}
	return {
		ok: true,
		trace: {
			version: TRACE_VERSION,
			id: value.id,
			started_at: typeof value.started_at === "string" ? value.started_at : "",
			stopped_at: typeof value.stopped_at === "string" ? value.stopped_at : "",
			channel: TRACE_CHANNEL,
			capture_network: value.capture_network === true,
			steps,
			requests,
			requests_dropped: typeof value.requests_dropped === "number" ? Math.max(0, Math.floor(value.requests_dropped)) : 0
		}
	};
}

//#endregion
export { correlateRequests as a, redactUrl as c, capRequests as i, serializeTrace as l, TRACE_REQUEST_CAP as n, parseTrace as o, TRACE_VERSION as r, projectTrace as s, TRACE_CHANNEL as t };