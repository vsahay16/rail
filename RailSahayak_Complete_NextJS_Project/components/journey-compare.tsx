"use client";
import { useEffect, useState } from "react";
import { StationInput } from "./station-input";
import { stations } from "@/lib/stations";
import {
  Location,
  Layout,
  message,
  request,
  type Place,
  type Results,
  type Details,
} from "./scale-tools";
import {
  parseJourneyDate,
  todayInIndia,
  seatDayText,
  type SeatDay,
} from "@/lib/seat-availability";
import { price, futureDeparture } from "@/lib/travel-math";
import { trackEvent } from "@/lib/analytics";
import styles from "./scale.module.css";
import s from "./journey-compare.module.css";

const en = (english: string, _hi: string) => english;
const hindi = (_en: string, hi: string) => hi;
const empty = { id: "", name: "" };
const classes = ["SL", "3A", "3E", "2A", "1A", "CC", "2S", "EC"];
type Rail = {
  train: { number: string; name: string };
  from: { code: string; departure: string };
  to: { code: string; arrival: string };
  duration?: number;
};
type Quote = { day?: SeatDay; amount: number | null };
type RailData = {
  trains?: Rail[];
  trainNumber?: string;
  from?: string;
  to?: string;
  classCode?: string;
  breakdown?: { totalFare: unknown };
  calendar?: SeatDay[];
};
async function rail(params: Record<string, string>): Promise<RailData> {
  const r = await fetch("/api/rail?" + new URLSearchParams(params));
  if (!r.ok) throw new Error(String(r.status));
  const body = await r.json();
  if (!body.success || !body.data) throw new Error();
  return body.data;
}
const city = (code: string, label = "") =>
  stations.find((x) => x[0] === code)?.[2].split(" ")[0] ||
  label.replace(/ *\([^)]*\)$/, "");
const key = (r: Rail) => [r.train.number, r.from.code, r.to.code].join("-");
function duration(n?: number) {
  return n && n > 0 ? Math.floor(n / 60) + "h " + (n % 60) + "m" : "—";
}
export function JourneyCompare({ hi }: { hi: boolean }) {
  const t = hi ? hindi : en;
  const [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [date, setDate] = useState(todayInIndia),
    [cls, setClass] = useState("3A");
  const [a, setA] = useState(empty),
    [b, setB] = useState(empty),
    [exclude, omit] = useState("");
  const [trains, setTrains] = useState<Rail[]>(),
    [result, setResult] = useState<Results>(),
    [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [busy, work] = useState(""),
    [err, fail] = useState(""),
    [detail, show] = useState<{ i: number; data: Details }>(),
    [notice, note] = useState("");
  const [now, clock] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => clock(Date.now()), 30000);
    try {
      const raw = sessionStorage.getItem("railq-compare");
      sessionStorage.removeItem("railq-compare");
      if (raw) {
        const data = JSON.parse(raw);
        if (Math.abs(Date.now() - data.at) < 300000) {
          setFrom(data.from || "");
          setTo(data.to || "");
          setA({ id: "", name: city(data.from, data.a) });
          setB({ id: "", name: city(data.to, data.b) });
          const iso = parseJourneyDate(data.date);
          setDate(iso && iso >= todayInIndia() ? iso : "");
          if (classes.includes(data.cls)) setClass(data.cls);
          if (/^\d{5}$/.test(data.exclude)) omit(data.exclude);
        }
      }
    } catch {}
    return () => clearInterval(timer);
  }, []);
  function reset() {
    fail("");
    note("");
    setTrains(undefined);
    setQuotes({});
    setResult(undefined);
    show(undefined);
  }
  function station(origin: boolean, v: string) {
    reset();
    const code = v.trim().toUpperCase();
    if (origin) {
      setFrom(code);
      setA({ id: "", name: city(code) });
    } else {
      setTo(code);
      setB({ id: "", name: city(code) });
    }
  }
  async function compare() {
    reset();
    work("search");
    const [train, bus] = await Promise.allSettled([
      rail({ action: "between", from, to, date }),
      request<Results>({
        action: "search",
        from: a.id,
        to: b.id,
        date,
        offset: "0",
      }),
    ]);
    const errors: string[] = [];
    if (train.status === "fulfilled")
      setTrains(
        (train.value.trains || [])
          .filter((r) => r.train.number !== exclude)
          .sort(
            (x, y) =>
              Number(y.from.code === from && y.to.code === to) -
              Number(x.from.code === from && x.to.code === to),
          ),
      );
    else errors.push(t("Trains", "ट्रेन") + " · " + message(train.reason, t));
    if (bus.status === "fulfilled") setResult(bus.value);
    else errors.push(t("Buses", "बस") + " · " + message(bus.reason, t));
    fail(errors.join(" · "));
    clock(Date.now());
    work("");
    trackEvent("journey_compare_result", {
      outcome:
        errors.length === 2
          ? "error"
          : errors.length
            ? "incomplete"
            : "success",
    });
  }
  async function quote(r: Rail) {
    work(key(r));
    note("");
    const p = {
      train: r.train.number,
      from: r.from.code,
      to: r.to.code,
      date,
      class: cls,
      quota: "GN",
    };
    const [seat, fare] = await Promise.allSettled([
      rail({ ...p, action: "availability" }),
      rail({ ...p, action: "fare" }),
    ]);
    const day =
      seat.status === "fulfilled"
        ? seat.value.calendar?.find((x) => x.date === date)
        : undefined;
    const f = fare.status === "fulfilled" ? fare.value : undefined;
    const amount =
      f &&
      String(f.trainNumber) === p.train &&
      f.from === p.from &&
      f.to === p.to &&
      f.classCode === cls
        ? price(f.breakdown?.totalFare)
        : null;
    setQuotes((prev) => ({ ...prev, [key(r)]: { day, amount } }));
    clock(Date.now());
    work("");
    trackEvent("journey_quote_result", {
      outcome: day && amount ? "success" : "incomplete",
    });
  }
  async function more() {
    if (!result) return;
    work("more");
    note("");
    try {
      const next = await request<Results>({
        action: "search",
        from: a.id,
        to: b.id,
        date,
        offset: String(result.buses.length),
      });
      if (next.to !== result.to) throw new Error();
      setResult({
        ...next,
        buses: [...result.buses, ...next.buses],
        total: next.buses.length ? next.total : result.buses.length,
        partial: result.partial || next.partial,
      });
    } catch (e) {
      note(message(e, t));
    } finally {
      work("");
    }
  }
  async function details(i: number) {
    if (!result) return;
    note("");
    show(undefined);
    work("bus" + i);
    try {
      show({
        i,
        data: await request<Details>({
          action: "details",
          from: a.id,
          to: String(result.to),
          route: String(result.buses[i].routeId),
          date,
        }),
      });
    } catch (e) {
      note(message(e, t));
    } finally {
      work("");
    }
  }
  const valid = /^[A-Z0-9]{1,5}$/;
  const ready =
    valid.test(from) &&
    valid.test(to) &&
    from !== to &&
    a.id &&
    b.id &&
    a.id !== b.id &&
    date >= todayInIndia();
  const nearby = result && String(result.to) !== b.id;
  const options = (trains || []).map((r) => {
    const q = quotes[key(r)];
    const exact = r.from.code === from && r.to.code === to;
    const future = futureDeparture(date, r.from.departure, now);
    const available =
      q?.day?.kind === "available" &&
      q.day.canBook !== false &&
      q.day.seats !== 0;
    return {
      id: key(r),
      rail: r,
      index: -1,
      name: r.train.number + " · " + r.train.name,
      route: r.from.code + " → " + r.to.code,
      depart: r.from.departure,
      arrive: r.to.arrival,
      minutes: r.duration,
      amount: q?.amount ?? null,
      eligible: !!(exact && available && future && q?.amount),
      exact,
      future,
      status: q?.day
        ? seatDayText(q.day, hi)
        : q
          ? t("No seat data", "सीट की जानकारी नहीं")
          : t("Check seats", "सीट जाँचें"),
    };
  });
  const buses = (result?.buses || []).map((bus, i) => {
    const amount = price(bus.fare?.min);
    const exact = !nearby && bus.locationMatch?.exact !== false;
    const future = futureDeparture(
      bus.departureDate ? parseJourneyDate(bus.departureDate) || "" : date,
      bus.departureTime,
      now,
    );
    return {
      id: "bus" + i,
      rail: undefined,
      index: i,
      name: bus.operator + " · " + (bus.busType || ""),
      route:
        (bus.boardingPoint?.name || a.name) +
        " → " +
        (bus.droppingPoint?.name || result?.nearby || b.name),
      depart: bus.departureTime?.slice(0, 5),
      arrive: bus.arrivalTime?.slice(0, 5),
      minutes: bus.durationMinutes,
      amount,
      eligible: !!(
        exact &&
        future &&
        amount &&
        (bus.seats?.available ?? 0) > 0
      ),
      exact,
      future,
      status: (bus.seats?.available ?? "—") + t(" seats", " सीटें"),
    };
  });
  const shown = [...options, ...buses].sort(
    (x, y) =>
      Number(y.eligible) - Number(x.eligible) ||
      (x.amount ?? Infinity) - (y.amount ?? Infinity),
  );
  const best = shown.find((x) => x.eligible);
  return (
    <main className={styles.wrap}>
      <small>RAILQ / {t("JOURNEY PLANNER", "यात्रा योजना")}</small>
      <h1>{t("Train vs bus", "ट्रेन या बस")}</h1>
      <p>
        {t(
          "Choose railway stations and confirm the matching bus cities. Check a train to include its fare and availability in the comparison.",
          "रेलवे स्टेशन और बस के शहर चुनें। तुलना में किराया और सीटें जोड़ने के लिए ट्रेन जाँचें।",
        )}
      </p>
      {exclude && (
        <p>
          {t("Showing alternatives to", "इस ट्रेन के विकल्प")} {exclude} ·{" "}
          {t(
            "Verify your boarding points and travel date.",
            "स्टेशन और यात्रा की तारीख जाँचें।",
          )}{" "}
          <button
            disabled={!!busy}
            onClick={() => {
              omit("");
              reset();
            }}
          >
            {t("Include train", "ट्रेन भी दिखाएँ")}
          </button>
        </p>
      )}
      <fieldset disabled={!!busy}>
        <label>
          {t("Origin station", "प्रस्थान स्टेशन")}
          <StationInput
            name="from"
            hi={hi}
            value={from}
            onChange={(v) => station(true, v)}
          />
        </label>
        <label>
          {t("Arrival station", "गंतव्य स्टेशन")}
          <StationInput
            name="to"
            hi={hi}
            value={to}
            onChange={(v) => station(false, v)}
          />
        </label>
        <Location
          label={t("Bus from", "बस कहाँ से")}
          value={a}
          change={(v: Place) => {
            reset();
            setA(v);
          }}
          t={t}
        />
        <Location
          label={t("Bus to", "बस कहाँ तक")}
          value={b}
          change={(v: Place) => {
            reset();
            setB(v);
          }}
          t={t}
        />
        <label>
          {t("Travel date (IST)", "यात्रा तारीख (IST)")}
          <input
            type="date"
            value={date}
            min={todayInIndia()}
            onChange={(e) => {
              reset();
              setDate(e.target.value);
            }}
          />
        </label>
        <label>
          {t("Train class · General quota", "श्रेणी · सामान्य कोटा")}
          <select
            className={s.select}
            value={cls}
            onChange={(e) => {
              setClass(e.target.value);
              setQuotes({});
              note("");
            }}
          >
            {classes.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <button disabled={!ready} onClick={compare}>
          {busy === "search"
            ? t("Searching…", "खोज रहे हैं…")
            : t("Compare journeys", "तुलना करें")}
        </button>
        {!ready && (
          <small>
            {t(
              "Select two different bus stops from the suggestions and enter valid station codes and date.",
              "सूची से दो अलग बस स्टॉप चुनें और सही स्टेशन कोड व तारीख डालें।",
            )}
          </small>
        )}
      </fieldset>
      <div role="alert">{err}</div>
      {(trains || result) && (
        <>
          <section className={s.summary} aria-live="polite">
            <strong>
              {options.length} {t("trains", "ट्रेन")} · {buses.length} /{" "}
              {result?.total ?? "—"} {t("buses shown", "बसें दिखाई गईं")} ·{" "}
              {Object.keys(quotes).length} {t("trains checked", "ट्रेन जाँची गईं")}
            </strong>
            <h2>
              {best
                ? t(
                    "Lowest listed fare with seats",
                    "सीट सहित सबसे कम दिखाया गया किराया",
                  ) +
                  " · ₹" +
                  best.amount
                : t(
                    "No available fare verified yet",
                    "अभी उपलब्ध किराया नहीं मिला",
                  )}
            </h2>
            {best && (
              <p>
                {best.name} · {best.route}
              </p>
            )}
            <p>
              {t(
                "Only displayed buses and checked trains are compared. Bus prices are starting fares. Check seat restrictions and the exact stop before booking. Times in IST.",
                "केवल दिखाई गई बसें और जाँची गई ट्रेनें शामिल हैं। बस का शुरुआती किराया है। बुकिंग से पहले सीट की शर्तें और स्टॉप जाँचें। समय IST में है।",
              )}
            </p>
            {nearby && (
              <p>
                {t(
                  "Nearby bus destination excluded from ranking",
                  "नज़दीकी बस गंतव्य तुलना से बाहर",
                )}{" "}
                · {result?.nearby || result?.to}
              </p>
            )}
            {result?.partial && (
              <p>
                {t("Some bus operators unavailable", "कुछ बस ऑपरेटर उपलब्ध नहीं हैं")}
              </p>
            )}
          </section>
          {notice && <p role="alert">{notice}</p>}
          <div className={s.results}>
            {[options, buses].map((list, j) => (
              <section key={j} id={j ? "bus-options" : "rail-options"}>
                <h2>
                  {j ? t("Buses", "बसें") : t("Trains", "ट्रेन") + " · " + cls}
                </h2>
                {!list.length && (
                  <p>{t("No results to display", "कोई परिणाम नहीं")}</p>
                )}
                {[...list]
                  .sort(
                    (x, y) =>
                      Number(y.eligible) - Number(x.eligible) ||
                      (x.amount ?? Infinity) - (y.amount ?? Infinity),
                  )
                  .map((x) => (
                    <article
                      key={x.id}
                      className={x === best ? s.best : undefined}
                    >
                      <small>{x.name}</small>
                      <h3>
                        {x.depart || "—"} → {x.arrive || "—"} ·{" "}
                        {duration(x.minutes)}
                      </h3>
                      <p>
                        {x.route}
                        {!x.exact && (
                          <b> · {t("Different stop", "अलग स्टॉप")}</b>
                        )}
                      </p>
                      <p>
                        <b>
                          {x.amount
                            ? (j ? t("From ", "शुरू ") : "") + "₹" + x.amount
                            : "—"}
                        </b>{" "}
                        · {x.status}
                      </p>
                      {!x.future && (
                        <p>
                          {t(
                            "Departure past or unverified",
                            "प्रस्थान हो चुका है या अपुष्ट है",
                          )}
                        </p>
                      )}
                      {x.rail ? (
                        <button
                          disabled={!!busy || !x.future}
                          onClick={() => quote(x.rail!)}
                        >
                          {busy === x.id
                            ? "…"
                            : quotes[x.id]
                              ? t("Refresh quote", "फिर जाँचें")
                              : t("Check seats & fare", "सीट और किराया जाँचें")}
                        </button>
                      ) : (
                        result?.buses[x.index].routeId && (
                          <button
                            disabled={!!busy}
                            onClick={() =>
                              detail?.i === x.index
                                ? show(undefined)
                                : details(x.index)
                            }
                          >
                            {busy === x.id
                              ? "…"
                              : detail?.i === x.index
                                ? t("Close", "बंद करें")
                                : t("Seats & refund", "सीट और रिफंड")}
                          </button>
                        )
                      )}
                      {detail?.i === x.index && (
                        <Layout data={detail.data} t={t} />
                      )}
                    </article>
                  ))}
                {j === 1 &&
                  result &&
                  result.buses.length > 0 &&
                  result.buses.length < result.total && (
                    <button disabled={!!busy} onClick={more}>
                      {t("Load more buses", "और बसें देखें")}
                    </button>
                  )}
              </section>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
