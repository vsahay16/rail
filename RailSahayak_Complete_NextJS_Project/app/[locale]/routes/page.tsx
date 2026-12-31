import { pairs } from "@/lib/route-pairs";
import { pageMetadata } from "@/lib/request-seo";
import s from "@/components/planning.module.css";
type Props = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: Props) {
  return pageMetadata({
    locale: (await params).locale,
    path: "/routes",
    title: "Train and Bus Routes in India – Compare Journeys",
    titleHi: "भारत में ट्रेन और बस के मार्ग",
    description:
      "Choose a route to compare railway stations, train schedules, buses and fares for your travel date.",
    descriptionHi: "यात्रा का मार्ग चुनकर ट्रेन और बस का समय, किराया और सीटें जाँचें।",
  });
}
export default async function Page({ params }: Props) {
  const hi = (await params).locale === "hi",
    base = hi ? "/hi" : "",
    i = hi ? 1 : 0;
  return (
    <main className={s.block}>
      <h1>{hi ? "ट्रेन और बस के मार्ग" : "Compare train and bus routes"}</h1>
      <p>
        {hi
          ? "स्टेशन कोड देखकर मार्ग चुनें। फिर बस के शहर और तारीख की पुष्टि करें।"
          : "Choose a station pair, then confirm your bus cities and travel date. You can change the railway stations before searching."}
      </p>
      <div className={s.grid}>
        {pairs.map((r) => (
          <a key={r.slug} href={base + "/routes/" + r.slug}>
            <strong>
              {r.a[i]} → {r.b[i]}
            </strong>
            {r.from} → {r.to}
          </a>
        ))}
      </div>
      <p>
        <a href={base + "/train-vs-bus"}>
          {hi ? "दूसरा मार्ग खोजें" : "Search another route"} →
        </a>
      </p>
    </main>
  );
}
