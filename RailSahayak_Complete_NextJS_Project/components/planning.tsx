"use client";
import { useState, useEffect } from "react";
import { LocalizedLink as Link } from "./localized-link";
import { request } from "./scale-tools";
import s from "./planning.module.css";
export function Announcement({ hi }: { hi: boolean }) {
  const [fresh, set] = useState(false);
  useEffect(
    () => set(Date.now() < Date.parse("2027-01-30T00:00:00+05:30")),
    [],
  );
  return (
    <Link className={s.strip} href="/train-vs-bus">
      {fresh && <b>{hi ? "नया" : "NEW"} · </b>}
      {hi
        ? "टिकट कन्फर्म नहीं हुआ? दूसरी ट्रेन और बस के विकल्प देखें"
        : "Ticket still waitlisted? Compare other trains and buses"}{" "}
      →
    </Link>
  );
}
export function Plans({ hi }: { hi: boolean }) {
  return (
    <section className={s.block}>
      <h2>{hi ? "अपनी यात्रा की योजना बनाएँ" : "Plan your journey"}</h2>
      <div className={s.grid}>
        {[
          [
            "train-vs-bus",
            "Train vs bus",
            "Compare fares, journey times and overnight options.",
            "ट्रेन या बस",
            "किराया, समय और रात के विकल्प मिलाएँ।",
          ],
          [
            "connecting-trains",
            "Connecting trains",
            "Pick where to change and check the time between trains.",
            "कनेक्टिंग ट्रेन",
            "ट्रेन बदलने का स्टेशन और समय देखें।",
          ],
          [
            "train-history",
            "Train punctuality",
            "Check past journeys and average delays at each stop.",
            "ट्रेन का पिछला रिकॉर्ड",
            "हर स्टेशन पर औसत देरी देखें।",
          ],
          [
            "bus-search",
            "Bus search",
            "Check boarding points, seat layouts and refund estimates.",
            "बस खोजें",
            "बस स्टॉप, सीट और अनुमानित रिफंड देखें।",
          ],
          [
            "seat-availability",
            "Flexible dates",
            "Check which days have seats in your class.",
            "अन्य तारीखें",
            "अपनी श्रेणी में सीट मिलने की तारीखें देखें।",
          ],
          [
            "train-fare",
            "Train fares",
            "Look up the fare for your stations and class.",
            "ट्रेन किराया",
            "अपने स्टेशन और श्रेणी का किराया देखें।",
          ],
        ].map(([path, en, desc, h, d]) => (
          <Link key={path} href={"/" + path}>
            <strong>{hi ? h : en} →</strong>
            {hi ? d : desc}
          </Link>
        ))}
      </div>
      <Link href="/routes">{hi?"सभी ट्रेन और बस मार्ग":"Browse train and bus routes"} →</Link>
    </section>
  );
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
export function Delays({ hi }: { hi: boolean }) {
  const [train, set] = useState(""),
    [data, save] = useState<Stats>(),
    [busy, work] = useState(false),
    [error, fail] = useState(false);
  async function check() {
    work(true);
    fail(false);
    save(undefined);
    try {
      const v = await request<Stats>({ action: "delays", train });
      if (!v.stations?.length) throw Error();
      save(v);
    } catch {
      fail(true);
    } finally {
      work(false);
    }
  }
  return (
    <section className={s.block}>
      <div className={s.box}>
        <h2>
          {hi
            ? "स्टेशन के अनुसार ट्रेन की औसत देरी"
            : "Average train delay by station"}
        </h2>
        <p>
          {hi
            ? "एक दिन की जगह पिछले तीन महीनों की पूरी हुई यात्राओं का औसत देखें। यह आज की भविष्यवाणी नहीं है।"
            : "Enter a train number to see average arrival and departure delays across completed runs over the past three months. Today’s journey may differ."}
        </p>
        <label>
          {hi ? "ट्रेन नंबर" : "Train number"}
          <input
            inputMode="numeric"
            placeholder="19702"
            disabled={busy}
            maxLength={5}
            value={train}
            onChange={(e) => {
              set(e.target.value.replace(/\D/g, ""));
              save(undefined);
              fail(false);
            }}
          />
        </label>
        <button disabled={busy || train.length !== 5} onClick={check}>
          {busy ? "…" : hi ? "औसत देरी देखें" : "Check average delays"}
        </button>
        <div aria-live="polite">
          {error && (
            <p>
              {hi
                ? "रिकॉर्ड नहीं मिला। फिर प्रयास करें।"
                : "No history available. Check the number or try later."}
            </p>
          )}
          {data && (
            <>
              <p>
                {train} · {data.period?.fromDate} – {data.period?.toDate} ·{" "}
                {data.runs ?? "—"}{" "}
                {hi ? "यात्राएँ। — जानकारी नहीं" : "runs. — means no data."}
              </p>
              <div style={{ overflow: "auto", maxHeight: 420 }}>
                <table style={{ width: "100%", textAlign: "left" }}>
                  <thead>
                    <tr>
                      <th>{hi ? "स्टेशन" : "Stop"}</th>
                      <th>{hi ? "आगमन (मिनट)" : "Arrival (min)"}</th>
                      <th>{hi ? "प्रस्थान (मिनट)" : "Departure (min)"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.stations.map((r, i) => (
                      <tr key={i}>
                        <th>{r.code}</th>
                        <td>{r.arrival ?? "—"}</td>
                        <td>{r.departure ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
