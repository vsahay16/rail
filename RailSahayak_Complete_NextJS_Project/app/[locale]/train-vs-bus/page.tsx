import { pageMetadata } from "@/lib/request-seo";
import { JourneyCompare } from "@/components/journey-compare";
type Props = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: Props) {
  return pageMetadata({
    locale: (await params).locale,
    path: "/train-vs-bus",
    title: "Train vs Bus – Compare Available Fares and Travel Times",
    titleHi: "ट्रेन या बस – किराया, सीट और समय की तुलना",
    description:
      "Compare train and bus fares, seat availability and overnight journeys. Check nearby dates and find alternatives to a waitlisted or cancelled train.",
    descriptionHi:
      "वेटलिस्ट या रद्द ट्रेन के विकल्प खोजें। ट्रेन और बस की सीट, किराया और समय मिलाएँ।",
  });
}
export default async function Page({ params }: Props) {
  return <JourneyCompare hi={(await params).locale === "hi"} />;
}

