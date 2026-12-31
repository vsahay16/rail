import { notFound } from "next/navigation";
import { pageMetadata } from "@/lib/request-seo";
import { pairs } from "@/lib/route-pairs";
import { JourneyCompare } from "@/components/journey-compare";
import s from "@/components/planning.module.css";
type Props = { params: Promise<{ locale: string; pair: string }> };
function get(pair: string) {
  return pairs.find((x) => x.slug === pair) ?? notFound();
}
export async function generateMetadata({ params }: Props) {
  const { locale, pair } = await params,
    r = get(pair);
  return pageMetadata({
    locale,
    path: "/routes/" + pair,
    title: r.a[0] + " to " + r.b[0] + " Train vs Bus | Fares & Timings",
    titleHi: r.a[1] + " से " + r.b[1] + " ट्रेन और बस का किराया और समय",
    description:
      "Compare " +
      r.a[0] +
      " to " +
      r.b[0] +
      " buses and trains from " +
      r.from +
      " to " +
      r.to +
      ". Check fares, seats, travel times and alternative stations for your date.",
    descriptionHi:
      r.a[1] +
      " से " +
      r.b[1] +
      " के लिए बस और ट्रेन की तुलना करें। " +
      r.from +
      " से " +
      r.to +
      " की सीटें, समय और किराया जाँचें।",
  });
}
export default async function Page({ params }: Props) {
  const { locale, pair } = await params,
    r = get(pair),
    hi = locale === "hi",
    base = hi ? "/hi" : "",
    i = hi ? 1 : 0;
  return (
    <JourneyCompare
      key={pair}
      hi={hi}
      initial={{ from: r.from, to: r.to, a: r.a[0], b: r.b[0] }}
      title={
        hi
          ? r.a[1] + " से " + r.b[1] + " ट्रेन या बस"
          : r.a[0] + " to " + r.b[0] + " by train or bus"
      }
    >
      <section className={s.block}>
        <h2>
          {r.from} → {r.to} ·{" "}
          {hi ? "यात्रा में कितना समय लगेगा?" : "How long is the train journey?"}
        </h2>
        <p>
          {hi
            ? "5 जनवरी 2027 की समय सारणी के दो उदाहरण (RailKit, भारतीय समय)। ये आपकी चुनी गई तारीख के नतीजे नहीं हैं।"
            : "Two examples from RailKit’s 5 January 2027 timetable in IST. These stay fixed when you change the search date."}
        </p>
        <div className={s.grid}>
          {r.samples.map(([num, a, b, m]) => (
            <div key={num} className={s.box}>
              <strong>
                {hi ? "ट्रेन" : "Train"} {num}
              </strong>
              {r.from} {a} → {r.to} {b}{" "}
              {String(b) < String(a) ? (hi ? "अगले दिन" : "next day") : ""}
              <br />
              {Math.floor(Number(m) / 60)} {hi ? "घंटे" : "h"} {Number(m) % 60}{" "}
              {hi ? "मिनट" : "min"}
            </div>
          ))}
        </div>
        <p>
          {hi
            ? "इस खोज में दूसरे स्टेशन भी मिले"
            : "Other station pairs returned for this search"}{" "}
          · {r.other.join(", ")}.{" "}
          {hi
            ? "टिकट पर स्टेशन कोड मिलाएँ। बस से तुलना करते समय स्टॉप तक पहुँचने का समय और खर्च जोड़ें।"
            : "Check the codes on your ticket. Include the time and cost of getting to the bus stop before comparing fares."}
        </p>
        <p>
          {hi
            ? "वापसी के लिए प्रस्थान और गंतव्य बदलें और बस के शहर दोबारा चुनें।"
            : "For the return trip, swap the stations and reselect both bus cities."}
        </p>
        <a href={base + "/routes"}>{hi ? "सभी मार्ग" : "All routes"}</a> ·{" "}
        <a href={base + "/bus-refund-calculator"}>
          {hi ? "बस रिफंड" : "Bus refund calculator"}
        </a>
      </section>
    </JourneyCompare>
  );
}
