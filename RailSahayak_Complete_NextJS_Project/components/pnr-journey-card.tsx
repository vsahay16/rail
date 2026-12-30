"use client";
import { SavedJourneys } from "./saved-journeys";
import { trackEvent } from "@/lib/analytics";
import { PnrPrediction } from "@/components/pnr-prediction";
import { pnrSummary } from "@/lib/rail-data";
import { LocalizedLink as Link } from "@/components/localized-link";
import styles from "./pnr-journey-card.module.css";
type Summary = ReturnType<typeof pnrSummary>;
export function PnrJourneyCard({ summary: s, hi, pnr }: { summary: Summary; hi: boolean; pnr?: string }) {
  const text = (en: string, hindi: string) => hi ? hindi : en;
  const waiting = s.passengers.some(p => /WL/i.test(p.current));
  const rac = s.passengers.some(p => /^RAC\b/i.test(p.current));
  const confirmed = s.passengers.length > 0 && s.passengers.every(p => /^(CNF|CONFIRMED)\b/i.test(p.current));
  const step = waiting ? "waiting" : rac ? "rac" : confirmed ? "berth" : "chart";
  const nextHref = waiting ? "/guides/pnr-confirmation-probability" : rac ? "/guides/can-you-travel-with-rac-ticket" : confirmed ? "/seat-berth-finder" : "/guides/pnr-status-explained";
  const nextLabel = waiting ? text("Understand a waitlisted result and its estimate", "वेटलिस्ट परिणाम और उसका अनुमान समझें") : rac ? text("Understand your RAC result", "अपना RAC परिणाम समझें") : confirmed ? text("Understand your allocated berth", "आवंटित बर्थ समझें") : text("Understand your PNR result", "अपना PNR परिणाम समझें");
  const missing = text("Not provided", "जानकारी नहीं मिली");
  return <section className={styles.card} aria-label={text("Your journey result", "आपकी यात्रा का परिणाम")}>
    <header className={styles.header}><div><span className={styles.kicker}>{text("YOUR JOURNEY", "आपकी यात्रा")}</span><h2>{s.trainName || text("PNR result", "PNR परिणाम")} <small>{s.trainNumber}</small></h2><p>{s.from || missing} <span aria-hidden="true">→</span> {s.to || missing}</p></div><span className={styles.chart}>{s.chartStatus || missing}</span></header>
    <dl className={styles.facts}><div><dt>{text("Journey date", "यात्रा तारीख")}</dt><dd>{s.journeyDate || missing}</dd></div><div><dt>{text("Class", "श्रेणी")}</dt><dd>{s.travelClass || missing}</dd></div><div><dt>{text("Passengers returned", "मिले यात्री रिकॉर्ड")}</dt><dd>{s.passengers.length}</dd></div></dl>
    <div className={styles.people}>{s.passengers.map((p,i)=>{
      const rac=/^RAC\b/i.test(p.current), confirmed=/^(CNF|CONFIRMED)\b/i.test(p.current), waiting=/WL/i.test(p.current), cancelled=/^(CAN|CANCELLED)\b/i.test(p.current);
      const tone=confirmed?styles.confirmed:rac?styles.rac:waiting?styles.waiting:styles.neutral;
      const explanation=confirmed?text("Confirmed status reported. Check the assigned coach and berth below.","कन्फर्म स्थिति मिली है। नीचे आवंटित कोच और बर्थ देखें।"):rac?text("RAC is not a full confirmed berth. Check again for an allocation update.","RAC का अर्थ पूरी कन्फर्म बर्थ नहीं है। आवंटन में बदलाव के लिए दोबारा जाँचें।"):waiting?text("Still waitlisted. Verify the final status and ticket-specific travel eligibility before boarding.","अभी प्रतीक्षा सूची में है। चढ़ने से पहले अंतिम स्थिति और अपने टिकट की यात्रा पात्रता जाँचें।"):cancelled?text("Cancellation reported for this passenger.","इस यात्री की रद्द स्थिति मिली है।"):text("Check the official record if the status is unclear.","स्थिति स्पष्ट न हो तो आधिकारिक रिकॉर्ड जाँचें।");
      return <article className={styles.person} key={i}><div className={styles.personTop}><h3>{text("Passenger", "यात्री")} {p.number}</h3><strong className={`${styles.badge} ${tone}`}>{p.current || missing}</strong></div><div className={styles.change}><span>{text("Booked", "बुकिंग")} <b>{p.booking || missing}</b></span><span aria-hidden="true">→</span><span>{text("Current", "वर्तमान")} <b>{p.current || missing}</b></span></div><p>{explanation}</p><div className={styles.berth}>{text("Coach / berth", "कोच / बर्थ")}: <b>{[p.coach,p.berth,p.berthCode].filter(Boolean).join(" · ") || text("Not assigned or not returned", "आवंटित नहीं या जानकारी नहीं मिली")}</b></div></article>;
    })}</div>
    {pnr && s.passengers.some(p => /WL|^RAC/i.test(p.current)) && <PnrPrediction key={pnr} pnr={pnr} hi={hi} />}
    <nav className={styles.actions} aria-label={text("Next journey steps", "यात्रा के अगले चरण")}>
      {waiting && <Link className="primary-next-step" href={`/trains-between-stations?${new URLSearchParams({ from: s.fromCode, to: s.toCode, date: s.journeyDate })}`} onClick={() => trackEvent("next_step_clicked", {tool:"pnr-status",step:"alternatives"})}>{text("Compare seats on other trains or dates", "दूसरी ट्रेनों या तारीखों की सीटें मिलाएँ")} →</Link>}
      {waiting && <Link href="/train-vs-bus" className="route-seat-link" onClick={()=>{try{sessionStorage.setItem("railq-compare",JSON.stringify({from:s.fromCode,to:s.toCode,a:s.from,b:s.to,date:s.journeyDate,exclude:s.trainNumber,cls:s.travelClass,at:Date.now()}))}catch{} trackEvent("journey_cta_clicked",{tool:"pnr-status",step:"waiting"})}}>{text("Compare other trains and buses","अन्य ट्रेन और बस की तुलना करें")} →</Link>}
      {waiting && <Link href="/bus-search" onClick={()=>{try{sessionStorage.setItem("railq-bus",JSON.stringify([s.from,s.to,s.journeyDate]))}catch{} trackEvent("bus_alternative_clicked")}}>{text("Check buses for this journey","इस यात्रा के लिए बस देखें")} →</Link>}
      <Link className={waiting ? undefined : "primary-next-step"} href={nextHref} onClick={() => trackEvent("next_step_clicked", {tool:"pnr-status",step})}>{nextLabel} →</Link>
      {waiting && <Link href="/guides/waitlisted-ticket-after-chart-preparation">{text("Chart prepared and still WL?", "चार्ट के बाद भी WL है?")} →</Link>}
      {s.trainNumber && <Link href={`/train/${encodeURIComponent(s.trainNumber)}`}>{text("Train schedule", "ट्रेन समय-सारणी")} →</Link>}
      <Link onClick={() => trackEvent("next_step_clicked", {tool:"pnr-status",step:"running"})} href={s.trainNumber ? `/live-train-status?train=${encodeURIComponent(s.trainNumber)}` : "/live-train-status"}>{text("Check live running status", "लाइव ट्रेन स्थिति देखें")} →</Link>
    </nav>
    <SavedJourneys hi={hi} train={s.trainNumber} />
    <p className={styles.note}>{text("Latest provider response, not a ticket. Check each passenger separately.","प्रदाता से मिला नवीनतम उत्तर, यह टिकट नहीं है। हर यात्री की स्थिति अलग जाँचें।")}</p>
  </section>;
}


