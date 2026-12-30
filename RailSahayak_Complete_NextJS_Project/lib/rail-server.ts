import { coachOrPlatform } from "@/lib/railkit-tools";
import { metadataProblem, trainMetadata } from "@/lib/seat-availability";
import { callRailkit, normalizeRailkit, supportedActions } from "@/lib/railkit-provider";
import { createHash, createHmac } from "node:crypto";
import type { NextRequest } from "next/server";
import { record, type RailRecord } from "@/lib/rail-data";

export class RailServiceError extends Error {
  constructor(public code: string, message: string, public status = 503, public retryAfter = 60) { super(message); }
}
function configuration() {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new RailServiceError("PROTECTION_UNAVAILABLE", "Live lookups are temporarily unavailable.");
  return { url, key };
}
export async function database(path: string, body?: RailRecord, method?: string) {
  const config = configuration();
  try {
    const response = await fetch(`${config.url}/rest/v1/${path}`, {
      method: method ?? (body ? "POST" : "GET"),
      headers: { apikey: config.key, authorization: `Bearer ${config.key}`, "content-type": "application/json", ...(path.startsWith("rail_api_cache") && body ? { prefer: "resolution=merge-duplicates,return=minimal" } : path === "railq_tool_reports" ? { prefer: "return=minimal" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), cache: "no-store", signal: AbortSignal.timeout(path.startsWith("rail_api_cache") ? 1500 : 5000),
    });
    if (!response.ok) throw new Error("Storage unavailable");
    return response.status === 204 || (body && (path.startsWith("rail_api_cache") || path === "railq_tool_reports")) ? null : await response.json();
  } catch { throw new RailServiceError("PROTECTION_UNAVAILABLE", "Live lookups are temporarily unavailable."); }
}
function integerSetting(name: string, fallback: number, max: number) {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > max) throw new RailServiceError("PROTECTION_UNAVAILABLE", "Live lookup limits need configuration.");
  return value;
}
export async function limitVisitor(request: NextRequest, action: string) {
  const config = configuration();
  // Vercel overwrites this header at its trusted ingress; local development shares a bucket.
  const ip = (process.env.VERCEL ? (request.headers.get("x-vercel-forwarded-for") ?? "unknown") : "local").split(",")[0].trim();
  const fingerprint = createHmac("sha256", config.key).update(ip || "unknown").digest("hex");
  const group = ["pnr", "prediction"].includes(action) ? "pnr" : ["fare", "availability", "journey"].includes(action) ? "reservation" : "general";
  const limit = group === "pnr" ? 5 : group === "reservation" ? 10 : 30;
  const rate = record(await database("rpc/rail_api_take", { p_key: `${group}:${fingerprint}`, p_limit: limit, p_window: 600 }));
  if (rate.allowed !== true) throw new RailServiceError("RATE_LIMITED", "Too many lookups. Please wait before trying again.", 429, Number(rate.retry_after) || 600);
}
export async function limitPublicForm(request: NextRequest) {
  const config = configuration();
  const ip = (process.env.VERCEL ? request.headers.get("x-vercel-forwarded-for") ?? "unknown" : "local").split(",")[0].trim();
  const key = createHmac("sha256", config.key).update(ip || "unknown").digest("hex");
  const rate = record(await database("rpc/rail_api_take", { p_key: `forms:${key}`, p_limit: 5, p_window: 600 }));
  if (rate.allowed !== true) throw new RailServiceError("RATE_LIMITED", "Too many submissions. Please wait ten minutes.", 429);
}

export async function recordHealth(action: string, outcome: string, duration: number, cached: boolean) {
  try { await database("rpc/railq_record_health", { p_action: action, p_outcome: outcome, p_ms: Math.max(0, Math.round(duration)), p_cached: cached }); }
  catch { console.warn("RailQ monitoring write unavailable"); }
}
// Best-effort coalescing in this instance only. Shared cache/rate limits are database-backed.
const publicInFlight = new Map<string, Promise<Awaited<ReturnType<typeof fetchRailwayOnce>>>>();
export async function fetchRailway(endpoint: string, action: string, body?: RailRecord): Promise<Awaited<ReturnType<typeof fetchRailwayOnce>>> {
  if (action === "coach" || action === "platform") {
    const u = new URL(endpoint, "https://internal.invalid"), train = u.pathname.split("/")[2];
    const data = await fetchRailway(`/trains/${train}/live?date=${encodeURIComponent(u.searchParams.get("date") || "")}`, "live");
    return coachOrPlatform(data, action, u.searchParams.get("station") || "") as typeof data;
  }
  if (action === "pnr" || action === "fare") return fetchRailwayOnce(endpoint, action, body);
  const pending = publicInFlight.get(`${action}:${endpoint}`);
  if (pending) return pending;
  const job = fetchRailwayOnce(endpoint, action, body);
  if (publicInFlight.size < 128) publicInFlight.set(`${action}:${endpoint}`, job);
  try { return await job; } finally { if (publicInFlight.get(`${action}:${endpoint}`) === job) publicInFlight.delete(`${action}:${endpoint}`); }
}
async function fetchRailwayOnce(endpoint: string, action: string, body?: RailRecord) {
  if (!supportedActions.includes(action)) throw new RailServiceError(action === "prediction" ? "PREDICTION_DISABLED" : "TOOL_UNAVAILABLE", "This tool is unavailable with the current provider. Please use an official railway enquiry service.", 503, 0);
  if (process.env.RAILKIT_ENABLED !== "true") throw new RailServiceError("SERVICE_PAUSED", "Railway lookups are paused while the new provider is being verified.", 503, 0);
  const key = process.env.RAILKIT_API_KEY;
  if (!key) throw new RailServiceError("PROVIDER_NOT_CONFIGURED", "The live railway service has not been connected yet.");
  const base = action === "availability" ? "railkit:availability-v2:" : ["live", "between", "live-v2", "history", "timetable", "amenities", "cancelled", "train-search"].includes(action) ? "railkit:tools-v2:" : "railkit:adapter-v1:";
  const ttl: Record<string, number> = { live: 45, "live-v2": 45, history: 3600, timetable: 900, amenities: 86400, cancelled: 300, "train-search": 3600, schedule: 3600, between: 900, station: 45, coach: 3600, platform: 60, journey: 300 };
  const seconds = action === "availability" ? integerSetting("RAILKIT_AVAILABILITY_CACHE_SECONDS", 120, 600) : ttl[action] ?? 0;
  // PNR and fare are never persisted. Public seat searches contain no passenger data.
  const cacheKey = seconds ? createHash("sha256").update(`${base}${endpoint}${body ? JSON.stringify(body) : ""}`).digest("hex") : "";
  if (seconds) {
    const cached = await database(`rail_api_cache?cache_key=eq.${cacheKey}&expires_at=gt.${encodeURIComponent(new Date().toISOString())}&select=payload,fetched_at&limit=1`);
    if (Array.isArray(cached) && cached.length) {
      const row = record(cached[0]);
      return { ...record(row.payload), railq: { cached: true, fetchedAt: row.fetched_at, cacheSeconds: seconds } };
    }
  }
  if (action === "availability") {
    const url = new URL(endpoint, "https://internal.invalid"), train = url.pathname.split("/")[2];
    const metadataKey = createHash("sha256").update(`railkit:adapter-v1:/trains/${train}`).digest("hex");
    const cached = await database(`rail_api_cache?cache_key=eq.${metadataKey}&expires_at=gt.${encodeURIComponent(new Date().toISOString())}&select=payload&limit=1`);
    if (Array.isArray(cached) && cached.length) {
      const params = new URLSearchParams({ train, from: url.searchParams.get("source") || "", class: url.searchParams.get("classCode") || "", date: url.searchParams.get("journeyDate") || "" });
      const problem = metadataProblem(params, trainMetadata(record(cached[0]).payload));
      if (problem) throw new RailServiceError("INVALID_COMBINATION", problem, 400, 0);
    }
  }
  await reserveProviderCall();
  // Reserve each transport invocation, including errors. RailQ does not retry automatically.
  let result: {status: number; payload: RailRecord; retryAfter?: number};
  try { result = await callRailkit(endpoint, action, key); }
  catch { throw new RailServiceError("PROVIDER_UNAVAILABLE", "The railway data provider is unavailable. Please try again later.", 502); }
  const raw = result.payload;
  if (result.status < 200 || result.status >= 300 || raw.success !== true || raw.data === undefined || raw.data === null) {
    if ([401, 403].includes(result.status)) throw new RailServiceError("PROVIDER_AUTH_ERROR", "The railway provider connection requires attention. Please use the official enquiry service.", 503, 0);
    if (result.status === 400) throw new RailServiceError("INVALID_INPUT", "The provider could not accept these search details. Check the date, stations and train number.", 400, 0);
    if (result.status === 404) throw new RailServiceError("NOT_FOUND", "No result was found. The record may be expired or unavailable.", 404);
    if (result.status === 429) throw new RailServiceError("API_BURST_LIMIT", "The provider request allowance is temporarily unavailable. Wait before checking again.", 429, result.retryAfter ?? 60);
    throw new RailServiceError("PROVIDER_UNAVAILABLE", "The railway data provider did not return a usable result.", 502);
  }
  let payload: RailRecord;
  try { payload = normalizeRailkit(action, raw, endpoint); }
  catch { throw new RailServiceError("PROVIDER_UNAVAILABLE", "The provider returned an incomplete result. Please verify through the official enquiry service.", 502); }
  const fetchedAt = new Date().toISOString();
  if (seconds) {
    try { await database("rail_api_cache?on_conflict=cache_key", { cache_key: cacheKey, payload, fetched_at: fetchedAt, expires_at: new Date(Date.now() + seconds * 1000).toISOString() }); }
    catch { /* An already counted successful lookup can be displayed if cache storage fails. */ }
  }
  return { ...payload, railq: { cached: false, fetchedAt, cacheSeconds: seconds } };
}




export async function reserveProviderCall() {
  const quota = integerSetting("RAILKIT_MONTHLY_QUOTA", 0, 10000000);
  const burst = integerSetting("RAILKIT_BURST_LIMIT", 0, 10000);
  if (!quota || !burst) throw new RailServiceError("PROTECTION_UNAVAILABLE", "Configure the RailKit plan allowance before enabling lookups.");
  const budget = record(await database("rpc/railkit_api_reserve", {
    p_limit: Math.max(1, Math.floor(quota * 0.8)), p_burst: burst, p_reset_day: integerSetting("RAILKIT_QUOTA_RESET_DAY", 1, 28),
  }));
  if (budget.allowed !== true) throw new RailServiceError(String(budget.reason || "API_BUDGET_REACHED"), "Live requests are temporarily limited.", 429, Number(budget.retry_after) || 60);
}
