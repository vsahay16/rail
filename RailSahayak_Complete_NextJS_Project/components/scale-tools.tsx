"use client";
import { useEffect, useState } from "react";
import { todayInIndia, parseJourneyDate } from "@/lib/seat-availability";
import { trackEvent } from "@/lib/analytics";
import { estimateRefund } from "@/lib/travel-math";
import styles from "./scale.module.css";

export type Place = { id: string; name: string };
type Stop = { name: string; time: string; date: string; address: string };
type Seat = {
  id: string;
  deck: string;
  status: string;
  fare: number | null;
  seatType: string;
  reservation: string;
  position: { x: number; y: number; width: number; height: number };
};
export type Details = {
  services: { seats: Seat[] }[];
  boarding: Stop[];
  dropping: Stop[];
  policy?: {
    available?: boolean;
    partialCancellationAllowed?: boolean;
    summary: string;
    rules: {
      window: { label: string };
      refundPercent: number;
      cancellationFee: { percent: number; fixedAmountPerSeat: number };
    }[];
  };
};
export type Bus = {
  routeId: number;
  operator: string;
  busType: string;
  departureDate?: string;
  locationMatch?: { exact: boolean | null };
  departureTime: string;
  arrivalTime: string;
  arrivalDate: string;
  durationMinutes: number;
  fare?: { min: number };
  seats?: { available: number };
  boardingPoint?: { name: string };
  droppingPoint?: { name: string };
};
export type Results = {
  buses: Bus[];
  to: number;
  total: number;
  nearby?: string;
  partial: boolean;
};
type Train = {
  number: string;
  name: string;
  date: string;
  station: { lat: number; lon: number; name: string; code: string };
  next?: string;
  changed?: string;
};
type Snapshot = { trains: Train[]; stale: boolean; at: string };
type Translate = (en: string, hi: string) => string;
const blank = { id: "", name: "" };
export async function request<T>(
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch("/api/scale?" + new URLSearchParams(params), {
    signal,
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}
export function message(e: unknown, t: Translate) {
  const code = e instanceof Error ? e.message : "";
  if (code === "429")
    return t(
      "Search limit reached. Please try later.",
      "खोज सीमा पूरी हुई। बाद में प्रयास करें।",
    );
  if (code === "400")
    return t("Check your cities and date.", "शहर और तारीख जाँचें।");
  if (code === "404")
    return t(
      "No matching data. Try a different service.",
      "जानकारी नहीं मिली। दूसरी सेवा चुनें।",
    );
  return t(
    "Service unavailable. Please try again later.",
    "सेवा अभी उपलब्ध नहीं है। बाद में प्रयास करें।",
  );
}
export function Location({
  label,
  value,
  change,
  t,
}: {
  label: string;
  value: Place;
  change: (p: Place) => void;
  t: Translate;
}) {
  const [list, set] = useState<Place[]>([]),
    [info, note] = useState("");
  const [focus, active] = useState(false);
  useEffect(() => {
    if (!focus || value.id || value.name.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const options = await request<Place[]>(
          { action: "locations", q: value.name.trim() },
          controller.signal,
        );
        if (!controller.signal.aborted) {
          set(options);
          note(
            options.length ? "" : t("Try another city name", "दूसरा शहर लिखें"),
          );
        }
      } catch (e) {
        if (!controller.signal.aborted) note(message(e, t));
      }
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, focus, t]);
  return (
    <div
      className={styles.field}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          active(false);
          set([]);
        }
      }}
    >
      <label>
        {label}
        <input
          autoComplete="off"
          maxLength={80}
          placeholder={t("Enter city or area", "शहर या क्षेत्र")}
          value={value.name}
          onFocus={() => active(true)}
          onChange={(e) => {
            set([]);
            note("");
            change({ name: e.target.value, id: "" });
          }}
        />
      </label>
      {info && <small role="status">{info}</small>}
      {!!list.length && (
        <div className={styles.list}>
          {list.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                set([]);
                change(p);
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
export function Layout({ data, t }: { data: Details; t: Translate }) {
  return (
    <div>
      {data.services.map(({ seats }, i) => (
        <div key={i}>
          {[...new Set((seats || []).map((s) => s.deck))].map((deck) => {
            const items = seats.filter((s) => s.deck === deck);
            const grid = items.every(
              ({ position: p }) =>
                p &&
                [p.x, p.y, p.width, p.height].every(
                  (v) => Number.isInteger(v) && v >= 0 && v < 100,
                ) &&
                p.width > 0 &&
                p.height > 0,
            );
            return (
              <div key={deck}>
                <h4>
                  {deck === "upper"
                    ? t("Upper deck", "ऊपरी डेक")
                    : deck === "lower"
                      ? t("Lower deck", "निचला डेक")
                      : t("Deck ", "डेक ") + (deck ?? "")}
                </h4>
                <div className={styles.scroll}>
                  <div
                    className={styles.deck}
                    style={{ display: grid ? "grid" : "flex" }}
                  >
                    {items.map(
                      (
                        {
                          id,
                          status,
                          position: p,
                          fare,
                          seatType,
                          reservation,
                        },
                        j,
                      ) => (
                        <div
                          key={j}
                          data-free={status === "available"}
                          style={
                            grid
                              ? {
                                  gridColumn: p.x + 1 + " / span " + p.width,
                                  gridRow: p.y + 1 + " / span " + p.height,
                                }
                              : {}
                          }
                        >
                          <b>{id}</b> {seatType}
                          <br />
                          {status === "available"
                            ? t("Available", "उपलब्ध")
                            : status === "sold"
                              ? t("Sold", "बुक")
                              : t("Unknown", "अज्ञात")}{" "}
                          {fare != null ? "₹" + fare : ""}{" "}
                          {reservation && reservation !== "none" && reservation}
                        </div>
                      ),
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ))}
      {!data.services.some((s) => s.seats?.length) && (
        <p>{t("Seat layout unavailable", "सीट का नक्शा उपलब्ध नहीं है")}</p>
      )}
      {[data.boarding, data.dropping].map((stops, i) => (
        <details key={i}>
          <summary>
            {i
              ? t("Drop-off points", "उतरने की जगह")
              : t("Boarding points", "चढ़ने की जगह")}
          </summary>
          {stops?.length
            ? stops.map((s, j) => (
                <p key={j}>
                  {s.date} {s.time} · {s.name} {s.address}
                </p>
              ))
            : "—"}
        </details>
      ))}
      <details>
        <summary>{t("Cancellation per seat", "प्रति सीट रद्द शुल्क")}</summary>
        {data.policy?.summary}
        {data.policy?.rules?.map((r, i) => (
          <p key={i}>
            {r.window.label} · {t("Refund", "वापसी")} {r.refundPercent}% ·{" "}
            {t("Fee", "शुल्क")} {r.cancellationFee.percent}% + ₹
            {r.cancellationFee.fixedAmountPerSeat}
          </p>
        ))}
        {!data.policy?.rules?.length &&
          !data.policy?.summary &&
          t("Check with operator", "ऑपरेटर से पूछें")}
      </details>
      {data.policy?.available !== false && !!data.policy?.rules?.length && (
        <Refund policy={data.policy} t={t} />
      )}
    </div>
  );
}
function Refund({
  policy,
  t,
}: {
  policy: NonNullable<Details["policy"]>;
  t: Translate;
}) {
  const [fare, setFare] = useState("");
  return (
    <details>
      <summary>{t("Bus refund calculator", "बस रिफंड कैलकुलेटर")}</summary>
      <label>
        {t("Fare paid for one seat (₹)", "एक सीट का किराया (₹)")}
        <input
          inputMode="decimal"
          value={fare}
          placeholder="850"
          onChange={(e) => setFare(e.target.value.trim())}
        />
      </label>
      <p>
        {t(
          "Choose the row matching your cancellation time before departure. Estimates exclude taxes and booking charges. Confirm cutoffs with the operator.",
          "प्रस्थान से पहले बचे समय के अनुसार पंक्ति देखें। अनुमान में कर और बुकिंग शुल्क शामिल नहीं हैं। ऑपरेटर से समय सीमा जाँचें।",
        )}
      </p>
      {policy.partialCancellationAllowed === false && (
        <p>
          {t(
            "Partial cancellation is not allowed.",
            "आंशिक रद्दीकरण की अनुमति नहीं है।",
          )}
        </p>
      )}
      {fare &&
        policy.rules.map((r, i) => {
          const x = estimateRefund(
            fare,
            r.refundPercent,
            r.cancellationFee?.percent,
            r.cancellationFee?.fixedAmountPerSeat,
          );
          return (
            <p key={i}>
              {r.window.label}
              <br />
              {x ? (
                <b>
                  {t("Refund", "वापसी")} ₹{x.refund.toFixed(2)} ·{" "}
                  {t("Fee", "शुल्क")} ₹{x.fee.toFixed(2)}
                </b>
              ) : (
                t(
                  "Check fare or confirm the rule with the operator.",
                  "किराया या नियम जाँचें।",
                )
              )}
            </p>
          );
        })}
    </details>
  );
}
function MapView({ t }: { t: Translate }) {
  const [data, set] = useState<Snapshot>(),
    [q, filter] = useState(""),
    [train, pick] = useState<Train>(),
    [err, error] = useState(""),
    [busy, loading] = useState(false);
  const point = train?.station;
  const time = (v?: string) =>
    v && Number.isFinite(Date.parse(v))
      ? new Date(v).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) +
        " IST"
      : "—";
  const matches = data?.trains.filter((r) =>
    [r.number, r.name, r.station.name, r.station.code]
      .join(" ")
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
  return (
    <>
      <p>
        {t(
          "Find the last reported station, not an exact GPS location. Map tiles load from OpenStreetMap when you select a train.",
          "यह आखिरी दर्ज स्टेशन है, सटीक GPS स्थिति नहीं। ट्रेन चुनने पर नक्शा OpenStreetMap से लोड होगा।",
        )}
      </p>
      <button
        disabled={busy}
        onClick={async () => {
          loading(true);
          error("");
          pick(undefined);
          set(undefined);
          try {
            const result = await request<Snapshot>({ action: "map" });
            set(result);
            trackEvent("train_map_result", {
              outcome: result.trains.length ? "success" : "empty",
            });
          } catch (e) {
            error(message(e, t));
          } finally {
            loading(false);
          }
        }}
      >
        {busy
          ? "…"
          : data
            ? t("Refresh", "रीफ्रेश")
            : t("Load train positions", "ट्रेन की स्थिति देखें")}
      </button>
      {err && <p role="alert">{err}</p>}
      {data && (
        <>
          <p>
            {t("Last sweep", "अंतिम अपडेट")} · {time(data.at)}
          </p>
          {(data.stale ||
            !Date.parse(data.at) ||
            Date.now() - Date.parse(data.at) > 300000) && (
            <strong>
              {t(
                "Delayed snapshot. Verify before travelling.",
                "पुरानी जानकारी। यात्रा से पहले जाँचें।",
              )}
            </strong>
          )}
          <input
            aria-label={t("Find train", "ट्रेन खोजें")}
            placeholder={t(
              "Train number, name or station",
              "ट्रेन नंबर, नाम या स्टेशन",
            )}
            value={q}
            onChange={(e) => {
              filter(e.target.value);
              pick(undefined);
            }}
          />
          {train && point && (
            <article>
              <b>
                {train.number} · {train.name}
              </b>
              <p>
                {point.name} → {train.next || "—"} · {time(train.changed)}
              </p>
              {Number.isFinite(point.lat) &&
              Number.isFinite(point.lon) &&
              Math.abs(point.lat) <= 90 &&
              Math.abs(point.lon) <= 180 ? (
                <iframe
                  title={point.name}
                  referrerPolicy="no-referrer"
                  src={
                    "https://www.openstreetmap.org/export/embed.html?layer=mapnik&bbox=" +
                    [
                      point.lon - 0.08,
                      point.lat - 0.06,
                      point.lon + 0.08,
                      point.lat + 0.06,
                    ].join(",") +
                    "&marker=" +
                    point.lat +
                    "," +
                    point.lon
                  }
                />
              ) : (
                t("Coordinates unavailable", "स्थान उपलब्ध नहीं है")
              )}
            </article>
          )}
          <p>
            {matches?.length}{" "}
            {t("matches · showing up to 30", "परिणाम · पहले 30 तक")}
          </p>
          {matches?.slice(0, 30).map((r, i) => (
            <button className={styles.train} key={i} onClick={() => pick(r)}>
              {r.number} · {r.name} · {r.date}
              <br />
              {r.station.name} → {r.next || "—"}
            </button>
          ))}
        </>
      )}
    </>
  );
}
const english: Translate = (en) => en,
  hindi: Translate = (_, hi) => hi;
export function ScaleTools({ hi, map }: { hi: boolean; map: boolean }) {
  const t = hi ? hindi : english;
  const [from, start] = useState(blank),
    [to, end] = useState(blank),
    [date, day] = useState(todayInIndia);
  const [res, set] = useState<Results>(),
    [skip, page] = useState(0),
    [selected, pick] = useState<number>(),
    [details, show] = useState<Details>();
  const [busy, loading] = useState(false),
    [err, error] = useState("");
  useEffect(() => {
    if (map) return;
    try {
      const raw = sessionStorage.getItem("railq-bus");
      if (!raw) return;
      sessionStorage.removeItem("railq-bus");
      const [a, b, d] = JSON.parse(raw);
      if (typeof a === "string" && typeof b === "string") {
        start({ name: a.replace(/ *\([^)]*\)$/, ""), id: "" });
        end({ name: b.replace(/ *\([^)]*\)$/, ""), id: "" });
      }
      const iso = parseJourneyDate(d);
      if (iso && iso >= todayInIndia()) day(iso);
    } catch {}
  }, [map]);
  function clear() {
    set(undefined);
    show(undefined);
    pick(undefined);
    error("");
  }
  async function search(offset: number, route?: number) {
    loading(true);
    error("");
    show(undefined);
    pick(route);
    const event = route ? "bus_details_result" : "bus_search_result";
    try {
      const args = { from: from.id, to: to.id, date };
      if (route && res) {
        const d = await request<Details>({
          ...args,
          action: "details",
          route: String(route),
          to: String(res.to),
        });
        show(d);
        trackEvent(event, {
          outcome: d.services?.length ? "success" : "empty",
        });
      } else {
        set(undefined);
        const result = await request<Results>({
          ...args,
          action: "search",
          offset: String(offset),
        });
        set(result);
        page(offset);
        trackEvent(event, {
          outcome: result.buses.length ? "success" : "empty",
        });
      }
    } catch (e) {
      error(message(e, t));
      trackEvent(event, { outcome: "error" });
    } finally {
      loading(false);
    }
  }
  return (
    <main className={styles.wrap}>
      <small>RAILQ / {map ? "TRAIN MAP" : "BUS SEARCH"}</small>
      <h1>
        {map
          ? t("Live train map", "लाइव ट्रेन मानचित्र")
          : t("Find a bus", "बस खोजें")}
      </h1>
      {map ? (
        <MapView t={t} />
      ) : (
        <>
          <a href={hi ? "/hi/train-vs-bus" : "/train-vs-bus"}>
            {t("Compare with trains", "ट्रेन से तुलना करें")} →
          </a>
          <p>
            {t(
              "Select both places from suggestions. Times are in IST. Verify fares and availability with the operator before booking.",
              "दोनों जगहें सुझावों से चुनें। समय भारतीय मानक समय में है। बुकिंग से पहले किराया और सीटें जाँचें।",
            )}
          </p>
          <fieldset disabled={busy}>
            <Location
              label={t("From", "कहाँ से")}
              value={from}
              change={(p) => {
                clear();
                start(p);
              }}
              t={t}
            />
            <Location
              label={t("To", "कहाँ तक")}
              value={to}
              change={(p) => {
                clear();
                end(p);
              }}
              t={t}
            />
            <label>
              {t("Departure", "यात्रा तारीख")}
              <input
                type="date"
                min={todayInIndia()}
                value={date}
                onChange={(e) => {
                  clear();
                  day(e.target.value);
                }}
              />
            </label>
            <button
              disabled={
                !from.id || !to.id || to.id === from.id || date < todayInIndia()
              }
              onClick={() => search(0)}
            >
              {t("Search buses", "बस खोजें")}
            </button>
          </fieldset>
          {from.id && from.id === to.id && (
            <p>{t("Choose two different places.", "अलग-अलग जगहें चुनें।")}</p>
          )}
          <div role="status">{busy ? t("Loading…", "लोड हो रहा है…") : err}</div>
          {res && (
            <>
              <h2>
                {res.total ?? res.buses.length} {t("buses", "बसें")}
              </h2>
              {String(res.to) !== to.id && (
                <strong>
                  {t("Nearby destination", "नज़दीकी जगह")} ·{" "}
                  {res.nearby || res.to}
                </strong>
              )}
              {res.partial && (
                <p>
                  {t(
                    "Some operators could not be loaded.",
                    "कुछ ऑपरेटर उपलब्ध नहीं हैं।",
                  )}
                </p>
              )}
              {res.buses.map((b, i) => (
                <article key={i}>
                  <small>
                    {b.operator} · {b.busType}
                  </small>
                  <h3>
                    {b.departureTime?.slice(0, 5)} →{" "}
                    {b.arrivalTime?.slice(0, 5)} · {b.arrivalDate}
                  </h3>
                  <p>
                    {b.boardingPoint?.name} → {b.droppingPoint?.name}
                  </p>
                  <p>
                    <b>
                      {b.fare?.min != null
                        ? t("From ₹", "₹") + b.fare.min
                        : "—"}
                    </b>{" "}
                    · {b.seats?.available ?? "—"}{" "}
                    {t("seats available", "सीटें उपलब्ध")}{" "}
                    {b.durationMinutes
                      ? " · " +
                        Math.floor(b.durationMinutes / 60) +
                        "h " +
                        (b.durationMinutes % 60) +
                        "m"
                      : ""}
                  </p>
                  {b.routeId != null && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        selected === b.routeId && details
                          ? pick(undefined)
                          : search(skip, b.routeId)
                      }
                    >
                      {selected === b.routeId && details
                        ? t("Close", "बंद करें")
                        : t("Seats, stops & rules", "सीटें, स्टॉप और नियम")}
                    </button>
                  )}
                  {selected === b.routeId &&
                    (details ? (
                      <Layout data={details} t={t} />
                    ) : busy ? (
                      " …"
                    ) : (
                      err
                    ))}
                </article>
              ))}
              {skip > 0 && (
                <button disabled={busy} onClick={() => search(skip - 20)}>
                  {t("Previous", "पिछला")}
                </button>
              )}
              {skip + 20 < res.total && (
                <button disabled={busy} onClick={() => search(skip + 20)}>
                  {t("Next", "अगला")}
                </button>
              )}
            </>
          )}
        </>
      )}
      {!map&&<a href={(hi?"/hi":"")+"/bus-refund-calculator"}>{hi?"बस रिफंड कैलकुलेटर":"Calculate bus cancellation charges"} →</a>}
    </main>
  );
}
