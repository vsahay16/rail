import type { NextRequest } from "next/server";
import {
  limitVisitor,
  RailServiceError,
  reserveProviderCall,
} from "@/lib/rail-server";
import {
  parseJourneyDate,
  railkitDate,
  todayInIndia,
} from "@/lib/seat-availability";
import { record } from "@/lib/rail-data";

function resolvePath(p: URLSearchParams) {
  const action = p.get("action");
  const train = p.get("train") || "";
  if (action === "delays" && /^\d{5}$/.test(train))
    return "trains/" + train + "/delays";
  if (action === "map") return "trains/live-map";
  const q = (p.get("q") || "").trim();
  if (
    action === "locations" &&
    /^[\p{L}\p{M}][\p{L}\p{M} .()'-]{1,79}$/u.test(q)
  )
    return (
      "buses/locations/suggest/" +
      encodeURIComponent(q.toLowerCase()) +
      "?limit=6"
    );
  const [from, to, route, date, offset] = [
    "from",
    "to",
    "route",
    "date",
    "offset",
  ].map((k) => p.get(k) || "");
  const valid = (v: string) => /^[1-9]\d{0,14}$/.test(v);
  if (
    !valid(from) ||
    !valid(to) ||
    from === to ||
    parseJourneyDate(date) !== date ||
    date < todayInIndia()
  )
    return;
  const tail = [from, to, railkitDate(date)].join("/");
  if (action === "details" && valid(route))
    return "buses/" + route + "/details/" + tail;
  if (action === "search" && /^\d{1,5}$/.test(offset || "0"))
    return "buses/search/" + tail + "?limit=20&offset=" + (offset || "0");
}
const cache = new Map<string, { until: number; value: unknown }>();
const pending = new Map<string, Promise<unknown>>();
async function load(path: string, key: string) {
  await reserveProviderCall();
  const res = await fetch("https://api.railkit.in/api/v1/" + path, {
    headers: { "x-api-key": key, accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok)
    throw new RailServiceError(
      "PROVIDER",
      "",
      [400, 403, 404, 429].includes(res.status) ? res.status : 502,
    );
  const body = record(await res.json()),
    data = record(body.data);
  if (body.success !== true) throw new Error();
  if (path.includes("/suggest/")) {
    if (!Array.isArray(data.locations)) throw new Error();
    return data.locations
      .map((v) => ({ id: String(v.id), name: v.locationName || v.name }))
      .filter((v) => /^\d+$/.test(v.id) && typeof v.name === "string");
  }
  if (path.endsWith("/delays")) {
    if (
      String(data.trainNo) !== path.split("/")[1] ||
      !Array.isArray(data.stations)
    )
      throw new Error();
    return {
      period: data.period,
      runs: record(data.summary).totalRuns,
      stations: data.stations.map((x) => ({
        code: x.stationCode,
        arrival: record(x.arrival).averageDelayMinutes,
        departure: record(x.departure).averageDelayMinutes,
      })),
    };
  }
  if (path.startsWith("trains/")) {
    if (!Array.isArray(data.trains)) throw new Error();
    return {
      at: data.lastSweepAt,
      stale: data.stale !== false,
      trains: data.trains
        .map((t) => ({
          number: t.trainNo,
          name: t.trainName,
          date: t.journeyDate,
          station: t.currentStation,
          next: t.upcomingStation?.name,
          changed: t.lastChangedAt,
        }))
        .filter((t) => t.station?.name),
    };
  }
  const parts = path.split("/");
  if (path.includes("/details/")) {
    const trip = record(data.trip);
    if (
      [trip.routeId, trip.sourceId, trip.destinationId, trip.date].join("/") !==
        [parts[1], ...parts.slice(3)].join("/") ||
      !Array.isArray(data.services)
    )
      throw new Error();
    return {
      services: data.services,
      boarding: data.boardingPoints,
      dropping: data.droppingPoints,
      policy: trip.cancellationPolicy,
    };
  }
  const query = record(body.query);
  if (
    !Array.isArray(body.buses) ||
    String(query.fromCity) !== parts[2] ||
    String(query.toCity) !== parts[3] ||
    query.date !== parts[4].split("?")[0]
  )
    throw new Error();
  return {
    buses: body.buses,
    total: body.totalCount,
    to: query.effectiveDestinationId ?? query.toCity,
    nearby: record(body.fallback).destinationName,
    partial:
      Array.isArray(body.groupLoadErrors) && body.groupLoadErrors.length > 0,
  };
}
export async function GET(req: NextRequest) {
  const json = (value: unknown, status = 200) =>
    Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
  const path = resolvePath(req.nextUrl.searchParams);
  if (!path) return json({}, 400);
  const key = process.env.RAILKIT_API_KEY;
  if (!key || process.env.RAILKIT_ENABLED !== "true") return json({}, 503);
  try {
    await limitVisitor(req, "scale");
    const hit = cache.get(path);
    if (hit && hit.until > Date.now()) return json(hit.value);
    let task = pending.get(path);
    if (!task) {
      task = load(path, key)
        .then((value) => {
          const ttl = path.endsWith("/delays")
            ? 21600
            : path.includes("/suggest/")
              ? 3600
              : path.startsWith("trains/")
                ? 60
                : path.includes("/details/")
                  ? 0
                  : 30;
          if (ttl) {
            if (cache.size >= 100) cache.delete(cache.keys().next().value!);
            cache.set(path, { value, until: Date.now() + ttl * 1000 });
          }
          return value;
        })
        .finally(() => pending.delete(path));
      pending.set(path, task);
    }
    return json(await task);
  } catch (e) {
    return json({}, e instanceof RailServiceError ? e.status : 502);
  }
}
