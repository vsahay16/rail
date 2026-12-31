import { Estimate } from "@/components/bus-estimate";
import { pageMetadata } from "@/lib/request-seo";
import s from "@/components/planning.module.css";
type Props = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: Props) {
  return pageMetadata({
    locale: (await params).locale,
    path: "/bus-refund-calculator",
    title: "Bus Ticket Cancellation Charges & Refund Calculator",
    titleHi: "बस टिकट रद्द करने का शुल्क और रिफंड कैलकुलेटर",
    description:
      "Estimate your bus refund per seat from the operator’s cancellation percentage and fixed fee. No ticket number needed.",
    descriptionHi:
      "बस कंपनी के नियम के अनुसार एक सीट का रिफंड और कटौती जाँचें। टिकट नंबर की ज़रूरत नहीं है।",
  });
}
export default async function Page({ params }: Props) {
  const hi = (await params).locale === "hi";
  return (
    <main className={s.block}>
      <h1>{hi ? "बस टिकट रिफंड कैलकुलेटर" : "Bus ticket refund calculator"}</h1>
      <p>
        {hi
          ? "अपनी बस के नियम में प्रस्थान तक बचे समय के अनुसार कटौती देखें। अगर रिफंड 80% है तो कटौती 20% भरें। निश्चित शुल्क तभी जोड़ें जब वह अलग से लगता हो।"
          : "Find the cancellation window for the time left before departure. If the operator offers an 80% refund, enter 20 as the charge. Add a fixed fee only if it applies separately."}
      </p>
      <Estimate hi={hi} />
      <h2>{hi ? "कितने पैसे वापस मिलेंगे?" : "How much will I get back?"}</h2>
      <p>
        {hi
          ? "₹850 पर 20% की कटौती ₹170 है। अलग से ₹50 शुल्क हो तो ₹630 बचेंगे। यह केवल अनुमान है। टिकट रद्द करने से पहले बुकिंग सेवा की अंतिम राशि देखें।"
          : "On ₹850, a 20% charge takes ₹170. With a separate ₹50 fee, the estimated refund is ₹630. This tool does not cancel your ticket. Check the final amount with your booking service."}
      </p>
      <a href={(hi ? "/hi" : "") + "/bus-search"}>
        {hi
          ? "बस खोजें और रद्द करने के नियम देखें"
          : "Find a bus and check cancellation terms"}{" "}
        →
      </a>
    </main>
  );
}
