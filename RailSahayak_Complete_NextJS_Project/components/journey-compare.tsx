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
  from: { code: string; name?: string; departure: string };
  to: { code: string; name?: string; arrival: string };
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
async function getQuote(r: Rail, date: string, cls: string) {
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
    seat.status === "fulfilled" &&
    String(seat.value.trainNumber) === p.train &&
    seat.value.classCode === cls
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
  return { day, amount };
}
function minutes(time?: string) {
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d(:\d\d)?$/.test(time)) return NaN;
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}
type Stats = {
  period?: { fromDate: string; toDate: string };
  runs?: number;
  stations: {
    code: string;
    arrival: number | null;
    departure: number | null;
  }[];
};
function Explore({
  r,
  date,
  cls,
  hi,
  refresh,
  locked,
  current,
}: {
  r: Rail;
  date: string;
  cls: string;
  hi: boolean;
  refresh: () => void;
  locked: boolean;
  current?: Quote;
}) {
  const t = hi ? hindi : en;
  const [stats, set] = useState<Stats>(),
    [busy, work] = useState(""),
    [error, fail] = useState(false),
    [other, save] = useState<Record<string, Quote>>({});
  const dates = [-1, 0, 1]
    .map((n) =>
      new Date(Date.parse(date) + 86400000 * n).toISOString().slice(0, 10),
    )
    .filter((d) => d >= todayInIndia());
  async function check(d: string) {
    work(d);
    fail(false);
    try {
      if (d === "history")
        set(await request<Stats>({ action: "delays", train: r.train.number }));
      else {
        const q = await getQuote(r, d, cls);
        save((prev) => ({ ...prev, [d]: q }));
      }
    } catch {
      fail(true);
    } finally {
      work("");
    }
  }
  const fmt = (v?: number | null) =>
    typeof v === "number" && Number.isFinite(v)
      ? v + " " + t("min", "मिनट")
      : "—";
  return (
    <details className={s.panel}>
      <summary>
        {t("Flexible dates & delay history", "अन्य तारीखें और देरी का इतिहास")}
      </summary>
      <p>
        {cls} · {r.from.code} → {r.to.code} ·{" "}
        {t(
          "Check each date separately. Confirm the schedule before booking.",
          "हर तारीख अलग से जाँचें। बुकिंग से पहले समय जाँचें।",
        )}
      </p>
      {dates.map((d) => {
        const q = d === date && current ? current : other[d];
        return (
          <div key={d}>
            <button
              disabled={!!busy || locked}
              onClick={() => (d === date ? refresh() : check(d))}
            >
              {d} ·{" "}
              {busy === d
                ? "…"
                : q
                  ? t("Refresh", "फिर जाँचें")
                  : t("Check", "जाँचें")}
            </button>
            {q && (
              <p>
                {q.amount ? "₹" + q.amount : "—"} ·{" "}
                {q.day
                  ? seatDayText(q.day, hi)
                  : t("No seat data", "सीट की जानकारी नहीं")}
              </p>
            )}
          </div>
        );
      })}
      {!stats ? (
        <button disabled={!!busy} onClick={() => check("history")}>
          {busy === "history" ? "…" : t("Check average delays", "औसत देरी देखें")}
        </button>
      ) : (
        <p>
          {t("Historical averages", "औसत देरी")} · {stats.period?.fromDate} –{" "}
          {stats.period?.toDate} · {stats.runs ?? "—"} {t("runs", "यात्राएँ")}
          <br />
          {r.from.code} {t("departure", "प्रस्थान")} ·{" "}
          {fmt(stats.stations.find((x) => x.code === r.from.code)?.departure)}
          <br />
          {r.to.code} {t("arrival", "आगमन")} ·{" "}
          {fmt(stats.stations.find((x) => x.code === r.to.code)?.arrival)}
          <br />
          {t("— means no data", "— जानकारी उपलब्ध नहीं")}
        </p>
      )}
      {error && (
        <p role="alert">
          {t("Data unavailable. Try again.", "जानकारी नहीं मिली। फिर कोशिश करें।")}
        </p>
      )}
    </details>
  );
}
function Connect({
  from,
  to,
  date,
  hi,
  expanded = false,
  exclude,
}: {
  from: string;
  to: string;
  date: string;
  hi: boolean;
  expanded?: boolean;
  exclude: string;
}) {
  const t = hi ? hindi : en;
  const [via, change] = useState(""),
    [busy, work] = useState(false),
    [error, fail] = useState(false),
    [pairs, save] =
      useState<{ a: Rail; b: Rail; gap: number; total: number }[]>();
  async function find() {
    work(true);
    fail(false);
    save(undefined);
    const leg = async (from: string, to: string) =>
      (await rail({ action: "between", from, to, date })).trains?.filter(
        (x) =>
          x.from.code === from &&
          x.to.code === to &&
          x.train.number !== exclude &&
          futureDeparture(date, x.from.departure) &&
          Number(x.duration) > 0,
      ) || [];
    try {
      const [first, last] = await Promise.all([leg(from, via), leg(via, to)]);
      save(
        first
          .flatMap((a) =>
            last.flatMap((b) => {
              const end = minutes(a.from.departure) + Number(a.duration),
                gap = minutes(b.from.departure) - end;
              return a.train.number !== b.train.number &&
                end === minutes(a.to.arrival) &&
                gap >= 60 &&
                gap <= 360
                ? [
                    {
                      a,
                      b,
                      gap,
                      total: Number(a.duration) + gap + Number(b.duration),
                    },
                  ]
                : [];
            }),
          )
          .sort((a, b) => a.total - b.total)
          .slice(0, 8),
      );
    } catch {
      fail(true);
    } finally {
      work(false);
    }
  }
  return (
    <details open={expanded} className={s.panel}>
      <summary>
        {t("Find connecting trains", "कनेक्टिंग ट्रेन खोजें")} · {from} → {to}
      </summary>
      <p>
        {date} ·{" "}
        {t(
          "Both trains must depart on this date. Allow 1–6 hours at the same station. Schedules only. Check seats separately and allow for delays.",
          "दोनों ट्रेनें इसी दिन चलें। एक स्टेशन पर 1–6 घंटे का अंतर। केवल समय सारणी। सीटें अलग जाँचें और देरी का ध्यान रखें।",
        )}
      </p>
      <fieldset disabled={busy}>
        <label>
          {t("Change trains at", "यहाँ ट्रेन बदलें")}
          <StationInput
            name="via"
            hi={hi}
            value={via}
            onChange={(v) => {
              change(v.trim().toUpperCase());
              save(undefined);
              fail(false);
            }}
          />
        </label>
        <button
          disabled={!/^[A-Z0-9]{1,5}$/.test(via) || [from, to].includes(via)}
          onClick={find}
        >
          {busy ? "…" : t("Find connections", "विकल्प खोजें")}
        </button>
      </fieldset>
      {error && (
        <p role="alert">
          {t(
            "Schedules unavailable. Try again.",
            "समय सारणी नहीं मिली। फिर कोशिश करें।",
          )}
        </p>
      )}
      {pairs?.length === 0 && (
        <p>
          {t(
            "No matching connection. Try another station.",
            "कोई विकल्प नहीं। दूसरा स्टेशन चुनें।",
          )}
        </p>
      )}
      {pairs?.map(({ a, b, gap, total }) => (
        <article key={key(a) + key(b)}>
          <b>
            {a.train.number} · {a.train.name}
          </b>
          <p>
            {from} {a.from.departure} → {via} {a.to.arrival}
          </p>
          <strong>
            {t("Transfer", "अंतर")} · {duration(gap)}
          </strong>
          <p>
            {b.train.number} · {b.train.name}
            <br />
            {via} {b.from.departure} → {to} {b.to.arrival}
          </p>
          {t("Total", "कुल")} · {duration(total)}
        </article>
      ))}
    </details>
  );
}

export function JourneyCompare({
  hi,
  initial,
  title,
  children,
}: {
  hi: boolean;
  initial?: { from: string; to: string; a: string; b: string };
  title?: string;
  children?: React.ReactNode;
}) {
  const t = hi ? hindi : en;
  const [from, setFrom] = useState(initial?.from ?? ""),
    [to, setTo] = useState(initial?.to ?? ""),
    [date, setDate] = useState(todayInIndia),
    [cls, setClass] = useState("3A");
  const [a, setA] = useState(initial ? { id: "", name: initial.a } : empty),
    [b, setB] = useState(initial ? { id: "", name: initial.b } : empty),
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
      if (raw && !initial) {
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
    const { day, amount } = await getQuote(r, date, cls);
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
  const ranked = shown
    .filter((x) => x.eligible && Number(x.minutes) > 0)
    .sort((a, b) => Number(a.minutes) - Number(b.minutes));
  const night = ranked.find(
    (x) =>
      minutes(x.depart) >= 1080 &&
      minutes(x.depart) + Number(x.minutes) >= 1440,
  );
  const alternate = Array.from(
    new Set(
      (trains || [])
        .flatMap((r) => [
          r.from.code !== from ? r.from.code : "",
          r.to.code !== to ? r.to.code : "",
        ])
        .filter(Boolean),
    ),
  );

  return (
    <main className={styles.wrap}>
      <small>RAILQ / {t("JOURNEY PLANNER", "यात्रा योजना")}</small>
      <h1>{title ?? t("Train vs bus", "ट्रेन या बस")}</h1>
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
      {valid.test(from) &&
        valid.test(to) &&
        from !== to &&
        date >= todayInIndia() && (
          <Connect
            key={[from, to, date, exclude].join(":")}
            {...{ from, to, date, hi, exclude }}
          />
        )}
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
            {[ranked[0], night].map((pick, i) =>
              pick ? (
                <p key={i}>
                  <strong>
                    {i ? t("Overnight", "रात का सफ़र") : t("Fastest", "सबसे तेज़")}
                  </strong>{" "}
                  · {pick.name} · {pick.depart} → {pick.arrive} ·{" "}
                  {duration(pick.minutes)} · ₹{pick.amount}
                </p>
              ) : null,
            )}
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
          {alternate.length > 0 && (
            <aside className={s.panel}>
              <b>{t("Other stations on this route", "इस मार्ग के अन्य स्टेशन")}</b>
              <p>
                {t(
                  "Select a station pair to change your search. Check local travel time.",
                  "खोज बदलने के लिए स्टेशन चुनें। स्थानीय यात्रा का समय जाँचें।",
                )}
              </p>
              {(trains || [])
                .filter(
                  (r, i, list) =>
                    (r.from.code !== from || r.to.code !== to) &&
                    list.findIndex(
                      (v) =>
                        v.from.code === r.from.code && v.to.code === r.to.code,
                    ) === i,
                )
                .map((r) => (
                  <button
                    key={key(r)}
                    disabled={!!busy}
                    onClick={() => {
                      reset();
                      setFrom(r.from.code);
                      setTo(r.to.code);
                      document.querySelector("fieldset")?.scrollIntoView();
                    }}
                  >
                    {r.from.name} ({r.from.code}) → {r.to.name} ({r.to.code})
                  </button>
                ))}
            </aside>
          )}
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
                      {x.rail && (
                        <Explore
                          key={x.id + date + cls}
                          r={x.rail}
                          {...{ date, cls, hi }}
                          refresh={() => quote(x.rail!)}
                          locked={!!busy}
                          current={quotes[x.id]}
                        />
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
      <section className={s.panel}>
        <h2>{t("Which journey costs less?", "कौन सी यात्रा सस्ती है?")}</h2>
        <p>
          {t(
            "Check seats and fare for each train you want to compare. A ₹600 waitlisted fare cannot beat a ₹750 bus with seats in the available results. Bus fares start at the listed price. Check your seat and the cost of reaching the boarding point.",
            "हर चुनी ट्रेन का किराया और सीट जाँचें। ₹600 की वेटलिस्ट टिकट उपलब्ध विकल्पों में ₹750 की खाली सीट वाली बस से सस्ती नहीं गिनी जाएगी। बस का शुरुआती किराया दिखता है। सीट और स्टॉप पहुँचने का खर्च भी देखें।",
          )}
        </p>
        <Links hi={hi} />
      </section>
      {children}
    </main>
  );
}
export function TransferPage({ hi }: { hi: boolean }) {
  const [from, a] = useState(""),
    [to, b] = useState(""),
    [date, c] = useState(todayInIndia);
  const t = hi ? hindi : en;
  return (
    <main className={styles.wrap}>
      <h1>
        {t(
          "Find connecting trains via a station",
          "एक स्टेशन पर ट्रेन बदलकर यात्रा खोजें",
        )}
      </h1>
      <p>
        {t(
          "Enter your starting station, destination and date. Then choose where to change trains. Both departures must be on the same date in India.",
          "प्रस्थान स्टेशन, गंतव्य और तारीख डालें। फिर ट्रेन बदलने का स्टेशन चुनें। दोनों ट्रेनें एक ही दिन चलनी चाहिए।",
        )}
      </p>
      <fieldset>
        {[from, to].map((v, i) => (
          <label key={i}>
            {i ? t("To", "कहाँ तक") : t("From", "कहाँ से")}
            <StationInput
              name={i ? "to" : "from"}
              hi={hi}
              value={v}
              onChange={(x) => (i ? b : a)(x.trim().toUpperCase())}
            />
          </label>
        ))}
        <label>
          {t("Travel date", "यात्रा की तारीख")}
          <input
            type="date"
            min={todayInIndia()}
            value={date}
            onChange={(e) => c(e.target.value)}
          />
        </label>
      </fieldset>
      {from !== to &&
        [from, to].every((x) => /^[A-Z0-9]{1,5}$/.test(x)) &&
        date >= todayInIndia() && (
          <Connect
            key={from + "-" + to + date}
            {...{ from, to, date, hi }}
            expanded
            exclude=""
          />
        )}
      <h2>
        {t(
          "How much time do I have to change trains?",
          "ट्रेन बदलने के लिए कितना समय मिलेगा?",
        )}
      </h2>
      <p>
        {t(
          "RailQ shows scheduled gaps of 1 to 6 hours at the same station. An arrival at 10 am and departure at 11 am qualifies, but a 25-minute delay leaves just 35 minutes. Check both tickets separately.",
          "एक ही स्टेशन पर 1 से 6 घंटे के अंतर वाले विकल्प दिखते हैं। सुबह 10 बजे पहुँचकर 11 बजे दूसरी ट्रेन लेनी हो तो 25 मिनट की देरी से केवल 35 मिनट बचेंगे। दोनों टिकट अलग जाँचें।",
        )}
      </p>
      <Links hi={hi} />
    </main>
  );
}
function Links({ hi }: { hi: boolean }) {
  return (
    <nav style={{ display: "flex", flexWrap: "wrap", gap: 18 }}>
      {[
        ["seat-availability", "Check seats", "सीट जाँचें"],
        ["train-history", "Check average delays", "औसत देरी"],
        ["train-vs-bus", "Compare buses", "बस से तुलना"],
        ["connecting-trains", "Find connections", "ट्रेन बदलें"],
      ].map(([path, en, h]) => (
        <a key={path} href={(hi ? "/hi/" : "/") + path}>
          {hi ? h : en} →
        </a>
      ))}
    </nav>
  );
}
