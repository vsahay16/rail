import { pageMetadata } from "@/lib/request-seo";
import { ScaleTools } from "@/components/scale-tools";
type Props = { params: Promise<{ locale: string }> };
const map = String("live-train-map") === "live-train-map";
export async function generateMetadata({ params }: Props) {
  return pageMetadata({
    locale: (await params).locale,
    path: "/live-train-map",
    title: map
      ? "Live Train Map by Station"
      : "Bus Search, Fares and Seat Layouts",
    titleHi: map ? "लाइव ट्रेन मानचित्र" : "बस खोज, किराया और सीटें",
    description: map
      ? "Find a running train and see its latest reported station on a map."
      : "Compare bus fares, departure times, seats, stops and cancellation terms across India.",
    descriptionHi: map
      ? "ट्रेन का हाल ही में दर्ज स्टेशन नक्शे पर देखें।"
      : "बस का समय, किराया, सीटें और रद्द करने की शर्तें देखें।",
  });
}
export default async function Page({ params }: Props) {
  return <ScaleTools map={map} hi={(await params).locale === "hi"} />;
}
