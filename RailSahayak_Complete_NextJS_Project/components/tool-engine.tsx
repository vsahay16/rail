"use client";
import { extraInputProblem } from "@/lib/railkit-tools";
import { todayInIndia } from "@/lib/seat-availability";
import { metadataProblem, seatInputProblem, seatClasses, trainMetadata, type TrainMetadata } from "@/lib/seat-availability";
import { mobileRefreshEnabled } from "@/lib/protected-pages";
import { LocalizedLink as Link } from "./localized-link";
import { NextUsefulStep } from "@/components/next-useful-step";
import { rememberTrain } from "@/lib/local-journeys";

import { LookupProgress } from "./lookup-progress";
import { SavedJourneys } from "./saved-journeys";
import { ShareTool } from "./share-tool";
import { FormEvent, Suspense, useCallback, useState, useRef, useEffect } from "react";
import { ToolQueryPrefill } from "./tool-query-prefill";
import { StationInput } from "@/components/station-input";
import { ResultHelp } from "@/components/result-help";
import { Icon } from "@/components/icon";
import { useLanguage } from "@/components/language-provider";
import { RailProviderResult } from "@/components/rail-provider-result";
import { trackEvent } from "@/lib/analytics";
import { estimateRefund, cancellationHours } from "@/lib/refund";
import { classOptions, quotaOptions } from "@/lib/rail-booking-options";
import { railRequest, railError, liveResultOutcome } from "@/lib/rail-data";
import { railwayDateValue as dateValue, formatRailwayDate as formatDate, railwayCalendarIso, chartPlanningWindow } from "@/lib/railway-time";
import type { ToolConfig } from "@/lib/tool-registry";

type Option = [string, string, string];
type Field = { name: string; type?: "text" | "number" | "date" | "datetime-local" | "email" | "select" | "checkbox"; label: string; labelHi: string; placeholder?: string; placeholderHi?: string; options?: Option[]; min?: string; max?: string; step?: string };
type LocalResult = { code?: string; tone: "success" | "warning" | "error"; eyebrow: string; title: string; description: string; metrics?: Array<[string, string]>; calendarIso?: string };

const refundTicketOptions: Option[] = [["normal", "Ordinary ticket (no special refund policy)", "सामान्य टिकट (विशेष रिफंड नीति नहीं)"], ["tatkal", "Tatkal", "तत्काल"], ["special", "Special policy / unsure", "विशेष नीति / निश्चित नहीं"]];
const yesNo: Option[] = [["yes", "Yes", "हाँ"], ["no", "No", "नहीं"]];
const coachOptions: Option[] = [["SL3A", "Sleeper / AC 3 Tier", "स्लीपर / AC 3 टियर"], ["2A", "AC 2 Tier", "AC 2 टियर"], ["CC", "Chair Car", "चेयर कार"], ["2S", "Second Sitting", "सेकंड सिटिंग"], ["1A", "AC First Class", "AC प्रथम श्रेणी"]];

const fieldMap: Record<string, Field[]> = {
  "live-train-status": [{ name: "train", label: "Train number", labelHi: "ट्रेन नंबर", placeholder: "12951", type: "number" }, { name: "date", label: "Journey date", labelHi: "यात्रा तारीख", type: "date" }, {name:"source",label:"Tracking feed",labelHi:"ट्रैकिंग स्रोत",type:"select",options:[["v1","NTES feed via RailKit","RailKit का NTES स्रोत"],["v2","WIMT feed via RailKit","RailKit का WIMT स्रोत"]]}],
  "trains-between-stations": [{ name: "from", label: "From station code", labelHi: "शुरुआती स्टेशन कोड", placeholder: "NDLS" }, { name: "to", label: "To station code", labelHi: "मंज़िल स्टेशन कोड", placeholder: "MMCT" }, { name: "date", label: "Journey date", labelHi: "यात्रा तारीख", type: "date" }],
  "seat-availability": [{ name: "train", label: "Train number", labelHi: "ट्रेन नंबर", placeholder: "12952", type: "number" }, { name: "from", label: "From", labelHi: "कहाँ से", placeholder: "NDLS" }, { name: "to", label: "To", labelHi: "कहाँ तक", placeholder: "MMCT" }, { name: "date", label: "Journey date", labelHi: "यात्रा तारीख", type: "date" }, { name: "class", label: "Class", labelHi: "श्रेणी", type: "select", options: classOptions }, { name: "quota", label: "Quota", labelHi: "कोटा", type: "select", options: quotaOptions }],
  "train-schedule": [{ name: "train", label: "Train number", labelHi: "ट्रेन नंबर", placeholder: "12951", type: "number" }],
  "train-fare": [{ name: "train", label: "Train number", labelHi: "ट्रेन नंबर", placeholder: "12952", type: "number" }, { name: "from", label: "From", labelHi: "कहाँ से", placeholder: "NDLS" }, { name: "to", label: "To", labelHi: "कहाँ तक", placeholder: "MMCT" }, { name: "date", label: "Journey date", labelHi: "यात्रा तारीख", type: "date" }, { name: "class", label: "Class", labelHi: "श्रेणी", type: "select", options: classOptions }, { name: "quota", label: "Quota", labelHi: "कोटा", type: "select", options: quotaOptions }],
  "station-arrivals-departures": [{ name: "station", label: "Station code", labelHi: "स्टेशन कोड", placeholder: "NDLS" }, { name: "hours", label: "Time window", labelHi: "समय अवधि", type: "select", options: [["2", "Next 2 hours", "अगले 2 घंटे"], ["4", "Next 4 hours", "अगले 4 घंटे"], ["8", "Next 8 hours", "अगले 8 घंटे"]] }],
  "coach-position": [{ name: "train", label: "Train number", labelHi: "ट्रेन नंबर", placeholder: "12951", type: "number" }, { name: "date", label: "Journey date", labelHi: "यात्रा तारीख", type: "date" }],
  "platform-number": [{ name: "train", label: "Train number", labelHi: "ट्रेन नंबर", placeholder: "12951", type: "number" }, { name: "station", label: "Station code", labelHi: "स्टेशन कोड", placeholder: "NDLS" }, { name: "date", label: "Journey date", labelHi: "यात्रा तारीख", type: "date" }],
  "station-timetable": [{name:"station",label:"Station code",labelHi:"स्टेशन कोड"},{name:"date",label:"Date (optional; yesterday, today or tomorrow)",labelHi:"तारीख (वैकल्पिक; कल, आज या आने वाला कल)",type:"date"}],
  "station-facilities": [{name:"station",label:"Station code",labelHi:"स्टेशन कोड"}],
  "cancelled-trains": [],
  "train-history": [{name:"train",label:"Train number",labelHi:"ट्रेन नंबर",type:"number"},{name:"date",label:"Origin-departure date",labelHi:"शुरुआती स्टेशन से प्रस्थान तारीख",type:"date"}],
  "train-search": [{name:"query",label:"Train name or number prefix",labelHi:"ट्रेन का नाम या नंबर के शुरुआती अंक",placeholder:"Rajdhani / 123"}],
  "pnr-alerts": [{ name: "pnr", label: "10-digit PNR", labelHi: "10 अंकों का PNR", placeholder: "1234567890", type: "number" }, { name: "email", label: "Email for alerts", labelHi: "अलर्ट के लिए ईमेल", placeholder: "you@example.com", type: "email" }, { name: "consent", label: "I consent to secure PNR rechecks and email alerts", labelHi: "मैं सुरक्षित PNR जाँच और ईमेल अलर्ट के लिए सहमत हूँ", type: "checkbox" }],
  "booking-date-calculator": [{ name: "date", label: "Journey date from train origin", labelHi: "ट्रेन के शुरुआती स्टेशन से यात्रा तारीख", type: "date" }],
  "tatkal-time-calculator": [{ name: "date", label: "Journey date from train origin", labelHi: "ट्रेन के शुरुआती स्टेशन से यात्रा तारीख", type: "date" }, { name: "group", label: "Travel class group", labelHi: "यात्रा श्रेणी समूह", type: "select", options: [["ac", "AC classes", "AC श्रेणियाँ"], ["nonac", "Non-AC classes", "नॉन-AC श्रेणियाँ"]] }],
  "chart-preparation-calculator": [{ name: "departure", label: "Departure from the relevant charting station (IST)", labelHi: "लागू चार्टिंग स्टेशन से प्रस्थान (भारतीय समय)", type: "datetime-local" }],
  "booking-reminders": [{ name: "date", label: "Journey date from train origin", labelHi: "ट्रेन के शुरुआती स्टेशन से यात्रा तारीख", type: "date" }, { name: "type", label: "Reminder type", labelHi: "रिमाइंडर प्रकार", type: "select", options: [["general", "General booking opening", "सामान्य बुकिंग खुलना"], ["tatkal-ac", "Tatkal AC opening", "तत्काल AC खुलना"], ["tatkal-nonac", "Tatkal non-AC opening", "तत्काल नॉन-AC खुलना"]] }],
  "cancellation-deadline-calculator": [{ name: "ticketType", label: "Ticket type", labelHi: "टिकट प्रकार", type: "select", options: refundTicketOptions }, { name: "departure", label: "Scheduled departure (IST)", labelHi: "निर्धारित प्रस्थान (भारतीय समय)", type: "datetime-local" }, { name: "status", label: "Ticket status", labelHi: "टिकट स्थिति", type: "select", options: [["confirmed", "Confirmed", "कन्फर्म"], ["rac", "RAC", "RAC"], ["waitlist", "Waitlisted", "वेटलिस्ट"]] }],
  "refund-calculator": [{ name: "ticketType", label: "Ticket type", labelHi: "टिकट प्रकार", type: "select", options: refundTicketOptions },{ name: "fare", label: "Total fare for selected passengers, excluding service charges/GST (₹)", labelHi: "चुने यात्रियों का कुल किराया, सेवा शुल्क/GST के बिना (₹)", type: "number", min: "0" }, { name: "passengers", label: "Passengers", labelHi: "यात्री", type: "number", min: "1", max: "12" }, { name: "class", label: "Class", labelHi: "श्रेणी", type: "select", options: classOptions }, { name: "status", label: "Ticket status", labelHi: "टिकट स्थिति", type: "select", options: [["confirmed", "Confirmed", "कन्फर्म"], ["rac", "RAC", "RAC"], ["waitlist", "Waitlisted", "वेटलिस्ट"]] }, { name: "hours", label: "Hours before departure", labelHi: "प्रस्थान से पहले घंटे", type: "number", min: "0", step: "any" }],
  "seat-berth-finder": [{ name: "coach", label: "Coach type", labelHi: "कोच प्रकार", type: "select", options: coachOptions }, { name: "seat", label: "Seat / berth number", labelHi: "सीट / बर्थ नंबर", type: "number", min: "1", max: "120" }],
  "coach-layout": [{ name: "coach", label: "Coach type", labelHi: "कोच प्रकार", type: "select", options: coachOptions }],
  "status-code-decoder": [{ name: "code", label: "Status code", labelHi: "स्थिति कोड", placeholder: "GNWL", type: "text" }],
  "waitlist-guide": [{ name: "code", label: "Your waitlist category", labelHi: "आपकी वेटलिस्ट श्रेणी", type: "select", options: [["GNWL", "GNWL", "GNWL"], ["RLWL", "RLWL", "RLWL"], ["PQWL", "PQWL", "PQWL"], ["TQWL", "TQWL", "TQWL"], ["RAC", "RAC", "RAC"]] }],
  "vikalp-eligibility": [{ name: "eticket", label: "Is this an e-ticket?", labelHi: "क्या यह ई-टिकट है?", type: "select", options: yesNo }, { name: "waitlisted", label: "Is the booking waitlisted?", labelHi: "क्या बुकिंग वेटलिस्ट है?", type: "select", options: yesNo }, { name: "opted", label: "Did you opt for VIKALP?", labelHi: "क्या आपने VIKALP चुना था?", type: "select", options: yesNo }],
  "connection-buffer-calculator": [{ name: "arrival", label: "Expected arrival of first train (IST)", labelHi: "पहली ट्रेन का अपेक्षित आगमन (भारतीय समय)", type: "datetime-local" }, { name: "departure", label: "Departure of connecting train (IST)", labelHi: "कनेक्टिंग ट्रेन का प्रस्थान", type: "datetime-local" }, { name: "stationChange", label: "Do you need to change stations?", labelHi: "क्या स्टेशन बदलना है?", type: "select", options: yesNo }, { name: "delay", label: "Extra delay buffer (minutes)", labelHi: "अतिरिक्त देरी समय (मिनट)", type: "number", min: "0" }],
  "luggage-allowance": [{ name: "class", label: "Travel class", labelHi: "यात्रा श्रेणी", type: "select", options: classOptions }, { name: "adults", label: "Adult passengers", labelHi: "वयस्क यात्री", type: "number", min: "1", max: "12" }, { name: "children", label: "Children aged 5 to under 12", labelHi: "5 से 12 वर्ष से कम के बच्चे", type: "number", min: "0", max: "12" }],
};

const decoder: Record<string, [string, string, string, string]> = {
  CNF: ["Confirmed", "कन्फर्म", "Accommodation is confirmed; allocation details may appear later.", "सीट कन्फर्म है; आवंटन विवरण बाद में दिखाई दे सकता है।"], RAC: ["Reservation Against Cancellation", "रद्दीकरण के विरुद्ध आरक्षण", "Travel is generally permitted with shared accommodation until a berth opens.", "आम तौर पर साझा सीट के साथ यात्रा की अनुमति होती है, पूरी बर्थ बाद में मिल सकती है।"], GNWL: ["General Waiting List", "सामान्य प्रतीक्षा सूची", "A common waitlist category under the general quota.", "सामान्य कोटा की आम प्रतीक्षा सूची।"], RLWL: ["Remote Location Waiting List", "रिमोट लोकेशन प्रतीक्षा सूची", "Waitlist linked to selected intermediate-station quotas.", "चुनिंदा बीच के स्टेशन कोटा से जुड़ी प्रतीक्षा सूची।"], PQWL: ["Pooled Quota Waiting List", "पूल्ड कोटा प्रतीक्षा सूची", "Waitlist under a quota shared by selected stations.", "चुनिंदा स्टेशनों के साझा कोटा की प्रतीक्षा सूची।"], TQWL: ["Tatkal Waiting List", "तत्काल प्रतीक्षा सूची", "Waiting status under the Tatkal quota.", "तत्काल कोटा की प्रतीक्षा स्थिति।"], WL: ["Waiting List", "प्रतीक्षा सूची", "Not confirmed yet; check the final chart and official status.", "अभी कन्फर्म नहीं; अंतिम चार्ट और आधिकारिक स्थिति देखें।"], CAN: ["Cancelled", "रद्द", "The booking or passenger entry has been cancelled.", "बुकिंग या यात्री प्रविष्टि रद्द हो चुकी है।"],
};

const emptyFields: Field[] = [];
function initialForm(fields: Field[]) { return Object.fromEntries(fields.map((field) => [field.name, field.type === "checkbox" ? "false" : field.options?.[0]?.[0] ?? ""])); }
function money(value: number) { return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Math.max(0, value)); }
export function ToolEngine({ tool }: { tool: ToolConfig }) {
  const { language } = useLanguage(); const hi = language === "hi";
  const refresh = mobileRefreshEnabled(`/${tool.slug}`, language);
  const fields = fieldMap[tool.slug] ?? emptyFields;
  const [form, setForm] = useState<Record<string, string>>(() => ({ ...initialForm(fields), ...(tool.slug === "seat-availability" ? { class: "" } : {}), ...(["live-train-status","coach-position","platform-number"].includes(tool.slug) ? {date:todayInIndia()} : {}) }));
  const applyPrefill = useCallback((query: URLSearchParams) => {
    const defaults = initialForm(fields), prefill: Record<string, string> = {};
    const train = query.get("train");
    if (train && /^\d{5}$/.test(train)) prefill.train = train;
    for (const name of ["from", "to"]) {
      const code = query.get(name)?.toUpperCase();
      if (code && /^[A-Z0-9]{1,5}$/.test(code)) prefill[name] = code;
    }
    const date = query.get("date");
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) prefill.date = date;
    const travelClass = query.get("class"), quota = query.get("quota");
    if (travelClass && classOptions.some(([code]) => code === travelClass)) prefill.class = travelClass;
    if (quota && quotaOptions.some(([code]) => code === quota)) prefill.quota = quota;
    const allowed = Object.fromEntries(Object.entries(prefill).filter(([key]) => key in defaults));
    if (Object.keys(allowed).length) setForm(current => ({ ...current, ...allowed }));
  }, [fields]);
  const [loading, setLoading] = useState(false);
  const [knownTrain, setKnownTrain] = useState<TrainMetadata | null>(null);
  const [metadataBusy, setMetadataBusy] = useState(false);
  const [metadataNote, setMetadataNote] = useState("");
  const [retryAt, setRetryAt] = useState(0);
  const metadataLock = useRef(false);
  const activeMetadata = knownTrain?.number === form.train ? knownTrain : null;
  useEffect(() => {
    if (!retryAt) return;
    const timer = setTimeout(() => setRetryAt(0), Math.min(2147483647, Math.max(0, retryAt - Date.now())));
    return () => clearTimeout(timer);
  }, [retryAt]);
  async function loadTrainMetadata() {
    if (metadataLock.current || loading || retryAt > Date.now()) return;
    if (!/^\d{5}$/.test(form.train || "")) { setMetadataNote(hi ? "पहले सही पाँच अंकों का ट्रेन नंबर डालें।" : "Enter a five-digit train number first."); return; }
    const train = form.train; metadataLock.current = true; setMetadataBusy(true); setMetadataNote("");
    try {
      const result = await railRequest(new URLSearchParams({ action: "schedule", train }));
      if (!result.ok) { setMetadataNote(railError(result.payload, hi).message); if (result.retryAfter) setRetryAt(Date.now() + result.retryAfter * 1000); return; }
      const metadata = trainMetadata(result.payload); setKnownTrain(metadata);
      setForm(current => current.train === train && metadata.classes.length && !metadata.classes.includes(current.class) ? {...current, class: ""} : current);
      if (!metadata.classes.length) setMetadataNote(hi ? "प्रदाता ने श्रेणियों की सूची नहीं दी। टिकट या आधिकारिक समय-सारणी में श्रेणी जाँचें।" : "The provider did not return a class list. Verify the class against the official timetable or booking service.");
    } catch { setMetadataNote(hi ? "समय-सारणी नहीं मिली। फिर कोशिश करने से पहले जानकारी जाँचें।" : "Timetable unavailable. Verify the details before trying again."); }
    finally { setMetadataBusy(false); metadataLock.current = false; }
  }
  const submitting = useRef(false);
  const [localResult, setLocalResult] = useState<LocalResult | null>(null);
  const [providerResult, setProviderResult] = useState<Record<string, unknown> | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (loading || (!localResult && !providerResult)) return;
    const frame = requestAnimationFrame(() => { resultRef.current?.scrollIntoView({block:"nearest",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"}); resultRef.current?.focus({preventScroll:true}); });
    return () => cancelAnimationFrame(frame);
  }, [localResult, providerResult, loading]);
  const submitLabel = tool.live ? (hi ? "लाइव जानकारी देखें" : "Check live information") : (hi ? "परिणाम निकालें" : "Calculate result");
  function updateField(name: string, value: string) { setForm(current => ({...current, [name]:value, ...(name === "train" && tool.slug === "seat-availability" ? {class:""} : {})})); setLocalResult(null); setProviderResult(null); }
  function error(title: string, description: string) { setLocalResult({ tone: "error", eyebrow: hi ? "जानकारी जाँचें" : "Check the information", title, description }); }

  function calculate(form: Record<string, string>): LocalResult | null {
    const slug = tool.slug;
    if (["refund-calculator", "cancellation-deadline-calculator"].includes(slug) && form.ticketType === "special") {
      return { tone: "warning", eyebrow: hi ? "विशेष रिफंड नीति" : "Separate refund policy", title: hi ? "बुकिंग में लागू नियम देखें" : "Check the policy in your booking", description: hi ? "वंदे भारत स्लीपर, अमृत भारत II और विशेष नीति वाली सेवाओं पर सामान्य गणना लागू न करें। टिकट या अधिकृत बुकिंग सेवा में रद्दीकरण राशि और अंतिम समय देखें। यह विकल्प जानबूझकर रुपये या समय का अनुमान नहीं देता।" : "Do not apply the ordinary estimate to Vande Bharat Sleeper, Amrit Bharat II or services with a separate policy. Check the cancellation quote and deadline in your ticket or authorised booking service. No amount or deadline is estimated for this selection." };
    }
    if (slug === "booking-date-calculator" || slug === "booking-reminders") {
      const journey = dateValue(form.date); if (!journey) { error(hi ? "यात्रा तारीख चुनें" : "Select a journey date", hi ? "गणना के लिए सही तारीख जरूरी है।" : "A valid date is required for the calculation."); return null; }
      const opening = new Date(journey);
      let hour = 8; let days = 60; let event = hi ? "सामान्य बुकिंग खुलना" : "General booking opening";
      if (slug === "booking-reminders" && form.type !== "general") { days = 1; hour = form.type === "tatkal-ac" ? 10 : 11; event = form.type === "tatkal-ac" ? (hi ? "तत्काल AC बुकिंग" : "Tatkal AC booking") : (hi ? "तत्काल नॉन-AC बुकिंग" : "Tatkal non-AC booking"); }
      opening.setUTCDate(opening.getUTCDate() - days); opening.setUTCHours(hour, 0, 0, 0);
      return { tone: "success", eyebrow: hi ? "अनुमानित खुलने का समय" : "Expected opening time", title: formatDate(opening, hi), description: hi ? "सामान्य नियम पर आधारित अनुमान। विशेष ट्रेन या नियम अपवाद हो सकते हैं।" : "An estimate based on the general rule. Special trains or rule exceptions may apply.", metrics: [[hi ? "यात्रा तारीख" : "Journey date", formatDate(journey, hi, false)], [hi ? "रिमाइंडर" : "Reminder", event]], calendarIso: railwayCalendarIso(opening) };
    }
    if (slug === "tatkal-time-calculator") {
      const journey = dateValue(form.date); if (!journey) { error(hi ? "यात्रा तारीख चुनें" : "Select a journey date", hi ? "ट्रेन के शुरुआती स्टेशन की यात्रा तारीख डालें।" : "Use the journey date from the train’s originating station."); return null; }
      const opening = new Date(journey); opening.setUTCDate(opening.getUTCDate() - 1); opening.setUTCHours(form.group === "ac" ? 10 : 11, 0, 0, 0);
      return { tone: "success", eyebrow: hi ? "अनुमानित तत्काल समय" : "Expected Tatkal time", title: formatDate(opening, hi), description: hi ? "AC के लिए सुबह 10 बजे और नॉन-AC के लिए सुबह 11 बजे के सामान्य नियम पर आधारित।" : "Based on the general 10:00 AM AC and 11:00 AM non-AC opening rule.", calendarIso: railwayCalendarIso(opening) };
    }
    if (slug === "chart-preparation-calculator") {
      const departure = dateValue(form.departure); if (!departure) { error(hi ? "प्रस्थान समय डालें" : "Enter the departure time", hi ? "शुरुआती या लागू चार्टिंग स्टेशन का निर्धारित भारतीय समय भरें।" : "Use the scheduled departure at the origin or relevant charting station, in IST."); return null; }
      const window = chartPlanningWindow(departure);
      return { tone: "warning", eyebrow: hi ? "पहले चार्ट की योजना अवधि" : "First-chart planning window", title: hi ? "प्रस्थान से लगभग 9–18 घंटे पहले" : "Approximately 9–18 hours before departure", description: hi ? "मार्च 2026 की मंत्रालय घोषणा की व्यापक अवधि पर आधारित। यह ट्रेन का निश्चित चार्ट समय या लाइव स्थिति नहीं है। सही चार्टिंग स्टेशन का समय डालें; वास्तविक चार्ट की पुष्टि आधिकारिक PNR जाँच से करें। इस अवधि के समाप्त होने को चार्ट तैयार होने या टिकट कन्फर्म होने का प्रमाण न मानें।" : "Based on the broad range in the March 2026 Ministry announcement, not a train-specific chart timetable or live status. Use the relevant charting station. Verify actual chart preparation through official PNR enquiry; reaching the end of this window does not prove that the chart is ready or your ticket is confirmed.", metrics: [[hi ? "18 घंटे पहले" : "18 hours before", formatDate(window.start, hi)], [hi ? "9 घंटे पहले" : "9 hours before", formatDate(window.end, hi)], [hi ? "निर्धारित प्रस्थान" : "Scheduled departure", formatDate(departure, hi)]] };
    }
    if (slug === "cancellation-deadline-calculator") {
      const departure = dateValue(form.departure); if (!departure) { error(hi ? "प्रस्थान समय डालें" : "Enter scheduled departure", hi ? "समय-सीमा निकालने के लिए यह जरूरी है।" : "It is required to calculate the windows."); return null; }
      const marks = cancellationHours(form.status, form.ticketType).map((hours) => { const date = new Date(departure); date.setUTCMinutes(date.getUTCMinutes() - hours * 60); return [hours === .5 ? (hi ? "30 मिनट पहले" : "30 minutes before") : `${hours} ${hi ? "घंटे पहले" : "hours before"}`, formatDate(date, hi)] as [string, string]; });
      if (!marks.length) return { tone: "warning", eyebrow: hi ? "कन्फर्म तत्काल" : "Confirmed Tatkal", title: hi ? "सामान्य रद्दीकरण पर रिफंड नहीं" : "No ordinary cancellation refund", description: hi ? "कन्फर्म तत्काल टिकट को स्वेच्छा से रद्द करने पर सामान्यतः रिफंड नहीं मिलता। ट्रेन रद्द होने जैसे अपवादों के लिए अधिकृत बुकिंग सेवा देखें।" : "Confirmed Tatkal normally has no refund for voluntary cancellation. For exceptions such as a cancelled train, check your authorised booking service." };
      return { tone: "warning", eyebrow: hi ? "योजना के लिए रद्दीकरण समय" : "Cancellation planning times", title: hi ? "इन समयों से पहले कार्रवाई करें" : "Act before these times", description: form.status === "confirmed" ? (hi ? "सामान्य कन्फर्म टिकट की 2026 में घोषित 72/24/8 घंटे की सीमाएँ। 72 घंटे से अधिक पर न्यूनतम शुल्क, 72 से 24 घंटे पर 25%, 24 से कम और 8 घंटे तक 50%, 8 घंटे से कम पर सामान्य रिफंड नहीं। लागू न्यूनतम शुल्क और विशेष नियम जाँचें। अंतिम मिनट तक न रुकें; बुकिंग में दिखाई गई कार्रवाई और राशि मान्य हैं।" : "Uses the announced 2026 ordinary confirmed-ticket windows: over 72 hours, flat minimum; 72 to 24 hours, 25%; below 24 down to 8 hours, 50%; below 8 hours, no ordinary refund. Applicable minimum charges and exceptions matter. Do not wait until the boundary; follow the action and quote in your booking.") : (hi ? "RAC/वेटलिस्ट के प्रकाशित सामान्य नियम की 30 मिनट सीमा। सभी यात्रियों की स्थिति समान मानकर दिखाया गया है। पूरी तरह वेटलिस्ट ई-टिकट की स्वतः रद्दीकरण प्रक्रिया और मिश्रित टिकट अलग हैं। बुकिंग में उपलब्ध कार्रवाई की पुष्टि करें।" : "Uses the published ordinary RAC/waitlist 30-minute cutoff, assuming all selected passengers have the same status. Automatic handling of fully waitlisted e-tickets and mixed-status tickets is separate. Confirm the available action in your booking."), metrics: marks };
    }
    if (slug === "refund-calculator") {
      if (["fare", "passengers", "hours"].some((key) => !form[key]?.trim())) { error(hi ? "सभी जानकारी भरें" : "Complete all fields", hi ? "किराया, यात्रियों की संख्या और समय जरूरी हैं।" : "Fare, passenger count and hours are required."); return null; }
      try {
        const estimate = estimateRefund({ fare: Number(form.fare), passengers: Number(form.passengers), hours: Number(form.hours), travelClass: form.class, status: form.status, ticketType: form.ticketType });
        return { tone: "warning", eyebrow: hi ? "अनुमानित रिफंड" : "Estimated refund", title: money(estimate.refund), description: estimate.confirmedTatkal ? (hi ? "स्वेच्छा से रद्द किए गए कन्फर्म तत्काल टिकट पर सामान्यतः रिफंड नहीं मिलता। ट्रेन रद्द होने जैसे अपवादों के लिए आधिकारिक नियम देखें।" : "Confirmed Tatkal tickets normally have no refund for voluntary cancellation. Exceptional cases, such as a cancelled train, follow separate official rules.") : (hi ? "सामान्य स्वैच्छिक रद्दीकरण का अनुमान; सभी चुने यात्रियों की स्थिति समान हो। कन्फर्म टिकट के लिए 2026 की 72/24/8 घंटे सीमाएँ और प्रकाशित श्रेणी न्यूनतम शुल्क प्रयुक्त हैं। RAC/वेटलिस्ट के लिए सामान्य 30 मिनट नियम है। GST, सेवा शुल्क और विशेष दावे शामिल नहीं। पुराने आधिकारिक पन्नों में अलग सीमाएँ मिल सकती हैं; टिकट की लागू नीति और बुकिंग में दिखाई राशि की पुष्टि करें।" : "Planning estimate for ordinary voluntary cancellation, with the same status for all selected passengers. Confirmed tickets use the announced 2026 72/24/8-hour windows and published class minimums; RAC/waitlist uses the ordinary 30-minute rule. Excludes GST, service fees and exceptional claims. Older official pages show different windows: confirm your ticket policy and the amount offered by your booking service."), metrics: [[hi ? "अनुमानित कटौती" : "Estimated deduction", money(estimate.deduction)], [hi ? "दिया गया किराया" : "Entered fare", money(Number(form.fare))]] };
      } catch { error(hi ? "सही किराया, यात्री और समय दें" : "Enter valid fare, passengers and hours", hi ? "यात्री 1–12 पूर्ण संख्या हों और समय शून्य या अधिक हो।" : "Use 1–12 whole passengers, a positive fare and non-negative hours."); return null; }
    }
    if (slug === "seat-berth-finder") {
      const seat = Number(form.seat); if (!(seat > 0)) { error(hi ? "सीट नंबर डालें" : "Enter a seat number", hi ? "सही सकारात्मक संख्या इस्तेमाल करें।" : "Use a valid positive number."); return null; }
      if (form.coach === "1A") return { tone: "warning", eyebrow: hi ? "कोच आवंटन जरूरी" : "Coach allocation required", title: hi ? "1A बर्थ केवल सीट नंबर से तय नहीं होती" : "1A berth cannot be reliably decoded from seat number alone", description: hi ? "केबिन/कूप और बर्थ चार्ट आवंटन से देखें।" : "Check cabin/coupe and berth through the final allocation." };
      const patterns: Record<string, string[]> = { SL3A: ["Lower", "Middle", "Upper", "Lower", "Middle", "Upper", "Side Lower", "Side Upper"], "2A": ["Lower", "Upper", "Lower", "Upper", "Side Lower", "Side Upper"], CC: ["Window", "Middle", "Aisle", "Aisle", "Middle", "Window"], "2S": ["Window", "Middle", "Aisle", "Aisle", "Middle", "Window"] };
      const hiMap: Record<string, string> = { Lower: "लोअर बर्थ", Middle: "मिडिल बर्थ", Upper: "अपर बर्थ", "Side Lower": "साइड लोअर", "Side Upper": "साइड अपर", Window: "विंडो सीट", Aisle: "आइल सीट" };
      const pattern = patterns[form.coach]; const type = pattern[(seat - 1) % pattern.length];
      return { tone: "success", eyebrow: hi ? "अनुमानित सीट प्रकार" : "Expected seat type", title: hi ? hiMap[type] ?? type : type, description: hi ? "सामान्य कोच नंबरिंग पर आधारित। वास्तविक रेक लेआउट अलग हो सकता है।" : "Based on common coach numbering. The actual rake layout can differ.", metrics: [[hi ? "सीट नंबर" : "Seat number", String(seat)], [hi ? "कोच प्रकार" : "Coach type", form.coach]] };
    }
    if (slug === "status-code-decoder" || slug === "waitlist-guide") {
      const code = form.code.trim().toUpperCase(); const info = decoder[code]; if (!info) { error(hi ? "कोड नहीं मिला" : "Code not found", hi ? "CNF, RAC, GNWL, RLWL, PQWL, TQWL, WL या CAN आज़माएँ।" : "Try CNF, RAC, GNWL, RLWL, PQWL, TQWL, WL or CAN."); return null; }
      return { tone: code === "CNF" ? "success" : "warning", eyebrow: code, title: hi ? info[1] : info[0], description: hi ? info[3] : info[2] };
    }
    if (slug === "vikalp-eligibility") {
      const likely = form.eticket === "yes" && form.waitlisted === "yes" && form.opted === "yes";
      return { tone: likely ? "warning" : "error", eyebrow: hi ? "पात्रता संकेत" : "Eligibility indication", title: likely ? (hi ? "आपकी बुकिंग पर VIKALP विचार हो सकता है" : "Your booking may be considered for VIKALP") : (hi ? "दिए गए उत्तरों से VIKALP लागू नहीं दिखता" : "VIKALP does not appear applicable from these answers"), description: hi ? "यह गारंटी नहीं है। वैकल्पिक ट्रेन आवंटन उपलब्धता और रेलवे नियम पर निर्भर करता है।" : "This is not a guarantee. Alternate-train allocation depends on availability and railway rules." };
    }
    if (slug === "connection-buffer-calculator") {
      const arrival = dateValue(form.arrival); const departure = dateValue(form.departure); if (!arrival || !departure) { error(hi ? "दोनों समय डालें" : "Enter both times", hi ? "आगमन और अगली ट्रेन का प्रस्थान जरूरी है।" : "Arrival and connecting departure are required."); return null; }
      const total = Math.floor((departure.valueOf() - arrival.valueOf()) / 60000); const recommended = form.stationChange === "yes" ? 180 : 90; const usable = total - Number(form.delay || 0); const safe = usable >= recommended;
      return { tone: safe ? "success" : "warning", eyebrow: hi ? "व्यावहारिक कनेक्शन संकेत" : "Practical connection indication", title: safe ? (hi ? `${usable} मिनट उपलब्ध — उचित बफर` : `${usable} minutes available — reasonable buffer`) : (hi ? `${usable} मिनट उपलब्ध — जोखिम अधिक` : `${usable} minutes available — higher risk`), description: hi ? "यह गारंटी नहीं है। ट्रेन देरी, प्लेटफॉर्म दूरी, भीड़ और स्टेशन बदलाव को ध्यान में रखें।" : "This is not a guarantee. Consider delays, platform distance, crowding and station changes.", metrics: [[hi ? "कुल अंतर" : "Total gap", `${total} min`], [hi ? "सुझाया न्यूनतम" : "Suggested minimum", `${recommended} min`]] };
    }
    if (slug === "luggage-allowance") {
      const allowance: Record<string, number> = { "1A": 70, "2A": 50, "3A": 40, "3E": 40, CC: 40, SL: 40, "2S": 35 }; const adults = Math.max(1, Number(form.adults)); const children = Math.max(0, Number(form.children)); const kg = (allowance[form.class] ?? 35) * adults + ((allowance[form.class] ?? 35) / 2) * children;
      return { tone: "warning", eyebrow: hi ? "अनुमानित मुफ्त सीमा" : "Estimated free allowance", title: `${kg} kg`, description: hi ? "सामान नियम, न्यूनतम/अधिकतम सीमा और विशेष वस्तुएँ अलग हो सकती हैं। आधिकारिक नियम सत्यापित करें।" : "Luggage rules, minimum/maximum limits and special articles can differ. Verify the official rules.", metrics: [[hi ? "प्रति वयस्क आधार" : "Base per adult", `${allowance[form.class] ?? 35} kg`], [hi ? "बच्चे" : "Children", String(children)]] };
    }
    if (slug === "coach-layout") return { tone: "success", eyebrow: hi ? "प्रतिनिधि लेआउट" : "Representative layout", title: hi ? "नीचे सामान्य सीट क्रम देखें" : "See the common seat sequence below", description: hi ? "वास्तविक कोच और रेक में अंतर हो सकता है।" : "The actual coach and rake may differ." };
    return null;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); if(submitting.current || metadataLock.current || retryAt > Date.now()) return; setLocalResult(null); setProviderResult(null);
    if (!tool.live) { if (tool.slug === "chart-preparation-calculator") trackEvent("calculator_submitted", {tool: tool.slug}); const submitted = new FormData(event.currentTarget); const calculated = calculate({ ...form, ...Object.fromEntries(fields.filter(field => field.type !== "checkbox").map(field => [field.name, String(submitted.get(field.name) ?? form[field.name] ?? "")])) }); if (calculated) { setLocalResult(calculated); trackEvent("calculator_completed", { tool: tool.slug, outcome: calculated.tone }); } else if (tool.slug === "chart-preparation-calculator") trackEvent("calculator_validation_error", {tool: tool.slug}); return; }
    if (tool.slug === "seat-availability") {
      const params = new URLSearchParams(form);
      const problem = seatInputProblem(params) || (activeMetadata ? metadataProblem(params, activeMetadata) : null);
      if (problem) { error(hi ? "यात्रा की जानकारी जाँचें" : "Check the journey details", hi ? "सही तारीख, अलग स्टेशन और ट्रेन में उपलब्ध श्रेणी चुनें। श्रेणियाँ देखने के लिए नीचे दिए बटन का उपयोग करें।" : problem); return; }
    }
    const trainTools = ["live-train-status", "seat-availability", "train-schedule", "train-fare", "coach-position", "platform-number", "train-history"];
    if (trainTools.includes(tool.slug) && !/^\d{5}$/.test(form.train ?? "")) { error(hi ? "सही 5 अंकों का ट्रेन नंबर डालें" : "Enter a valid 5-digit train number", hi ? "उदाहरण: 12952" : "For example: 12952"); return; }
    if (["trains-between-stations", "train-fare"].includes(tool.slug) && (!/^[A-Z0-9]{1,5}$/i.test(form.from?.trim() ?? "") || !/^[A-Z0-9]{1,5}$/i.test(form.to?.trim() ?? ""))) { error(hi ? "दोनों स्टेशन कोड जाँचें" : "Check both station codes", hi ? "उदाहरण: NDLS से MMCT" : "For example: NDLS to MMCT"); return; }
    if (["seat-availability", "train-fare"].includes(tool.slug) && !form.date) { error(hi ? "यात्रा तारीख चुनें" : "Select a journey date", hi ? "उपलब्धता और किराए के लिए तारीख जरूरी है।" : "A journey date is required for availability and fare."); return; }
    if (["station-arrivals-departures", "platform-number", "station-timetable", "station-facilities"].includes(tool.slug) && !/^[A-Z0-9]{1,5}$/i.test(form.station ?? "")) { error(hi ? "सही स्टेशन कोड डालें" : "Enter a valid station code", hi ? "उदाहरण: NDLS" : "For example: NDLS"); return; }
    const actionMap: Record<string, string> = { "live-train-status": "live", "trains-between-stations": "between", "seat-availability": "availability", "train-schedule": "schedule", "train-fare": "fare", "station-arrivals-departures": "station", "coach-position": "coach", "platform-number": "platform", "station-timetable":"timetable", "station-facilities":"amenities", "cancelled-trains":"cancelled", "train-history":"history", "train-search":"train-search" };
    const params = new URLSearchParams({ action: actionMap[tool.slug] ?? tool.slug }); Object.entries(form).forEach(([key, value]) => { if (value) params.set(key, ["from", "to", "station"].includes(key) ? value.trim().toUpperCase() : value); });
    if (tool.slug === "live-train-status" && form.source === "v2") params.set("action","live-v2");
    const problem = extraInputProblem(params.get("action") || "", params);
    if (problem) { error(hi ? "खोज की जानकारी जाँचें" : "Check search details", hi ? "ट्रेन की शुरुआती तारीख और फ़ील्ड की सीमाएँ जाँचें। लाइव जाँच पिछले पाँच दिनों तक और स्टेशन समय-सारणी कल, आज या आने वाले कल के लिए है।" : problem); return; }
    submitting.current = true; const started = performance.now(); setLoading(true); trackEvent("live_tool_submitted", { tool: tool.slug });
    try {
      const { payload, ok, retryAfter } = await railRequest(params);
      if (retryAfter) setRetryAt(Date.now() + retryAfter * 1000);
      if (!ok) { const problem = railError(payload, hi); setLocalResult({ tone: "warning", eyebrow: hi ? "लाइव जानकारी अनुपलब्ध" : "Live information unavailable", title: problem.title, code: problem.code, description: problem.message }); trackEvent("live_tool_result", { tool: tool.slug, outcome: "error", duration_ms: Math.round(performance.now() - started) }); }
      else { if (form.train) rememberTrain(form.train); setProviderResult(payload); trackEvent("live_tool_result", { tool: tool.slug, outcome: liveResultOutcome(tool.slug, payload), duration_ms: Math.round(performance.now() - started) }); }
    } catch { trackEvent("live_tool_result", { tool:tool.slug, outcome:"network_error", duration_ms:Math.round(performance.now()-started) }); error(hi ? "कनेक्शन रुक गया" : "Connection interrupted", hi ? "फिर प्रयास करें या आधिकारिक रेलवे सेवा देखें।" : "Try again or use an official railway service."); }
    finally { setLoading(false); submitting.current = false; }
  }

  function downloadCalendar() {
    if (!localResult?.calendarIso) return; const date = new Date(localResult.calendarIso); const stamp = date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); const end = new Date(date.valueOf() + 30 * 60000).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//RailQ//Journey Reminder//EN\r\nBEGIN:VEVENT\r\nUID:${crypto.randomUUID()}@railq.in\r\nDTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}\r\nDTSTART:${stamp}\r\nDTEND:${end}\r\nSUMMARY:${tool.title}\r\nDESCRIPTION:Verify the final opening time through official railway channels.\r\nEND:VEVENT\r\nEND:VCALENDAR`; const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" })); const anchor = document.createElement("a"); anchor.href = url; anchor.download = "railq-reminder.ics"; anchor.click(); URL.revokeObjectURL(url); trackEvent("calendar_reminder_downloaded", { tool: tool.slug });
  }

  const layoutPattern = form.coach === "2A" ? ["LB", "UB", "LB", "UB", "SL", "SU"] : form.coach === "CC" || form.coach === "2S" ? ["W", "M", "A", "A", "M", "W"] : form.coach === "1A" ? ["Cabin", "Cabin", "Coupe", "Coupe"] : ["LB", "MB", "UB", "LB", "MB", "UB", "SL", "SU"];

  if (tool.slug === "pnr-alerts") return <section className="tool-engine"><div className="engine-result warning"><span>{hi ? "जल्द आ रहा है" : "Coming soon"}</span><h2>{hi ? "PNR ईमेल अलर्ट अभी शुरू नहीं हैं" : "PNR email alerts are not active yet"}</h2><p>{hi ? "ईमेल सत्यापन और डिलीवरी परीक्षण पूरे होने तक हम PNR या ईमेल अनुरोध नहीं ले रहे हैं। बुकिंग और तत्काल के कैलेंडर रिमाइंडर उपलब्ध हैं।" : "We are not collecting PNR or email requests until email verification and delivery testing are complete. Booking and Tatkal calendar reminders remain available."}</p></div></section>;

  return <section className="tool-engine"><Suspense fallback={null}><ToolQueryPrefill onPrefill={applyPrefill} /></Suspense>{tool.slug === "trains-between-stations" && <h2>{hi ? "पहले स्टेशन के बीच ट्रेनें खोजें" : "Start with a station-to-station search"}</h2>}{tool.slug === "seat-availability" && <p className="task-entry-note">{hi ? "ट्रेन नंबर नहीं जानते? " : "Don’t know the train number? "}<Link href="/trains-between-stations">{hi ? "दो स्टेशनों के बीच ट्रेनें खोजें" : "Find trains between your stations"}</Link></p>}
    {tool.slug === "chart-preparation-calculator" && <p className="task-entry-note">{hi ? "पहले चार्ट की अनुमानित अवधि जानने के लिए चार्ट बनाने वाले स्टेशन से ट्रेन के निर्धारित प्रस्थान की तारीख और समय भरें। समय भारतीय मानक समय में दें।" : "Use the scheduled departure date and time at the station that prepares your chart. Enter it in Indian Standard Time to estimate the first-chart window."}</p>}
    {tool.slug === "waitlist-guide" && <p className="task-entry-note">{hi ? "अपनी वेटलिस्ट श्रेणी चुनकर अर्थ जानें। " : "Choose your waiting-list category to understand it. "}<Link href="/guides/gnwl-rlwl-pqwl-tqwl-difference">{hi ? "GNWL, RLWL, PQWL और TQWL की पूरी तुलना" : "Compare GNWL, RLWL, PQWL and TQWL"}</Link></p>}
    {tool.slug === "status-code-decoder" && <p className="task-entry-note">{hi ? "टिकट पर दिखा स्थिति कोड भरें। " : "Enter the status code printed in your ticket result. "}<Link href="/guides/pnr-status-explained">{hi ? "पूरी यात्री पंक्ति पढ़ने का तरीका" : "Learn how to read the full passenger result"}</Link></p>}
    {["live-train-status","coach-position","platform-number"].includes(tool.slug) && <p className="task-entry-note">{hi ? "ट्रेन जिस तारीख को अपने पहले स्टेशन से चली थी वह चुनें (आज या पिछले पाँच दिन)। प्लेटफॉर्म जाँच में अपना मंज़िल या बोर्डिंग स्टेशन डालें।" : "Select the date the train left its first station (today or the previous five days). For platform lookup, enter your destination or boarding station."}</p>}
    {tool.slug === "trains-between-stations" && <p className="task-entry-note">{hi ? "सभी निर्धारित दिन देखने के लिए तारीख खाली रखें। प्रदाता पास के टर्मिनल भी दिखा सकता है।" : "Leave the date blank for all scheduled days. The provider may also include nearby terminals."}</p>}
    {retryAt > 0 && <p role="status">{hi ? "अनुरोध सीमा लागू है। प्रदाता का प्रतीक्षा समय पूरा होने पर फिर खोज कर सकेंगे।" : "A request limit applies. Searching will be available again after the required waiting period."}</p>}
    <form id="rail-search" onSubmit={submit} aria-busy={loading} onKeyDown={event => {
      if (!refresh || !window.matchMedia("(max-width: 760px)").matches || event.defaultPrevented || event.key !== "Enter" || event.nativeEvent.isComposing) return;
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || ["checkbox", "date", "datetime-local"].includes(input.type)) return;
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement | HTMLSelectElement>("fieldset input, fieldset select"));
      const next = controls[controls.indexOf(input) + 1];
      if (next) { event.preventDefault(); next.focus(); }
    }}><fieldset disabled={loading || metadataBusy} className={`engine-fields fields-${Math.min(fields.length, 3)}`}>{fields.map((field) => <label className={field.type === "checkbox" ? "engine-checkbox" : ""} key={field.name}>{field.type === "checkbox" ? <><input type="checkbox" checked={form[field.name] === "true"} onChange={(event) => updateField(field.name, String(event.target.checked))} /><span>{hi ? field.labelHi : field.label}</span></> : <><span>{hi ? field.labelHi : field.label}</span>{["from", "to", "station"].includes(field.name) ? <StationInput name={field.name} hi={hi} value={form[field.name]} onChange={(value) => updateField(field.name, value)} /> : field.type === "select" ? <select name={field.name} value={form[field.name]} onChange={(event) => updateField(field.name, event.target.value)}>{tool.slug === "seat-availability" && field.name === "class" && <option value="" disabled>{hi ? "श्रेणी चुनें" : "Choose a class"}</option>}{(tool.slug === "seat-availability" && field.name === "class" ? seatClasses.filter(c => !activeMetadata?.classes.length || activeMetadata.classes.includes(c)).map(c => [c,c,c]) : field.options)?.map(([value, en, hindi]) => <option key={value} value={value}>{hi ? hindi : en}</option>)}</select> : <input name={field.name} type={field.name === "train" ? "text" : field.type ?? "text"} inputMode={field.name === "train" ? "numeric" : undefined} maxLength={field.name === "train" ? 5 : undefined} autoComplete={field.name === "train" ? "off" : undefined} enterKeyHint={refresh && field.name !== fields.at(-1)?.name ? "next" : "go"} min={field.min} max={field.max} step={field.step ?? (field.name === "fare" ? "0.01" : undefined)} value={form[field.name]} onChange={(event) => updateField(field.name, event.target.value.replace(field.type === "number" && ["train", "pnr", "seat"].includes(field.name) ? /\D/g : /$^/, ""))} placeholder={hi ? field.placeholderHi ?? field.placeholder : field.placeholder} />}</>}</label>)}</fieldset>    {tool.slug === "seat-availability" && <div className="task-entry-note">
      <p>{hi ? "हर ट्रेन में हर श्रेणी नहीं होती। पहले श्रेणियाँ जाँचें या अपनी बुकिंग सेवा में उनकी पुष्टि करें।" : "Not every train offers every class. Check its classes first or verify them with your booking service."}</p>
      <button type="button" onClick={loadTrainMetadata} disabled={loading || metadataBusy || retryAt > 0}>{metadataBusy ? (hi ? "समय-सारणी देख रहे हैं…" : "Checking timetable…") : (hi ? "ट्रेन की श्रेणियाँ देखें" : "Load this train’s classes")}</button>
      <p>{hi ? "यह बटन एक समय-सारणी खोज करता है; उपलब्ध कैश दोबारा इस्तेमाल होता है।" : "This button makes one timetable lookup; an existing cached result is reused."}</p>
      {activeMetadata?.classes.length ? <p>{hi ? "प्रदाता की श्रेणियाँ" : "Provider-listed classes"}: {activeMetadata.classes.join(", ")}</p> : <p>{hi ? "ट्रेन की श्रेणियाँ अभी सत्यापित नहीं हैं।" : "This train’s classes are not verified yet."}</p>}
      {metadataNote && <p role="status">{metadataNote}</p>}
    </div>}
<button className="engine-submit" type="submit" disabled={loading || metadataBusy || retryAt > 0}>{loading ? <><span className="spinner" />{hi ? "जानकारी मिल रही है" : "Getting information"}</> : <>{submitLabel}<Icon name="arrow" size={18} /></>}</button><p className="engine-disclaimer"><Icon name="shield" size={14} />{tool.live ? (hi ? "लाइव डेटा प्रदाता की उपलब्धता पर निर्भर करता है।" : "Live data depends on provider availability.") : (hi ? "यह योजना के लिए सहायक अनुमान है; महत्वपूर्ण नियम सत्यापित करें।" : "This is a planning aid; verify important rules.")}</p>{loading && <LookupProgress hi={hi} />}</form>
    {!loading && (fields.some(f => f.name === "train") || fields.some(f => f.name === "from")) && <SavedJourneys hi={hi} acceptsTrain={fields.some(f => f.name === "train")} acceptsRoute={fields.some(f => f.name === "from")} train={form.train} from={form.from} to={form.to} onChoose={values => { setForm(current => ({...current, ...Object.fromEntries(Object.entries(values).filter(([key]) => fields.some(f => f.name === key)))})); setLocalResult(null); setProviderResult(null); document.getElementById("rail-search")?.scrollIntoView({block:"nearest",behavior:"smooth"}); }} />}

    {tool.slug === "coach-layout" && <div className="coach-visual"><div className="coach-corridor">{hi ? "गलियारा / Aisle" : "Aisle"}</div><div className={`coach-seat-map map-${form.coach}`}>{Array.from({ length: 24 }, (_, index) => <span className={layoutPattern[index % layoutPattern.length].toLowerCase()} key={index}><b>{index + 1}</b><small>{layoutPattern[index % layoutPattern.length]}</small></span>)}</div><p>{hi ? "यह प्रतिनिधि लेआउट है। वास्तविक रेक संरचना अलग हो सकती है।" : "Representative layout only. The actual rake formation may differ."}</p></div>}

    {localResult && <div ref={resultRef} tabIndex={-1} className={`engine-result ${localResult.tone}`} aria-live="polite"><span>{localResult.eyebrow}</span><h2>{localResult.title}</h2><p>{localResult.description}</p>{localResult.metrics && <dl>{localResult.metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}{tool.slug === "booking-date-calculator" && localResult.tone === "success" && <Link className="primary-next-step" href={`/booking-reminders?date=${encodeURIComponent(form.date)}`} onClick={() => trackEvent("next_step_clicked", {tool:tool.slug,step:"reminder"})}>{hi ? "बुकिंग का कैलेंडर रिमाइंडर बनाएँ" : "Create a booking calendar reminder"}</Link>}{localResult.calendarIso && <button onClick={downloadCalendar}><Icon name="calendar" size={17} />{hi ? "कैलेंडर में जोड़ें" : "Add to calendar"}</button>}</div>}

    {["refund-calculator", "cancellation-deadline-calculator", "chart-preparation-calculator"].includes(tool.slug) && <div className="engine-disclaimer"><p>{hi ? "स्रोत समीक्षा: 13 अक्टूबर 2026। यह योजना में सहायता है, लाइव रेलवे रिकॉर्ड या रिफंड स्वीकृति नहीं। विशेष नीति वाली ट्रेन पर सामान्य गणना लागू न करें।" : "Sources reviewed: 13 October 2026. A planning aid, not a live railway record or refund approval. Do not use the ordinary calculation for trains with a separate policy."}</p><a href="https://www.pib.gov.in/PressReleasePage.aspx?PRID=2244597" target="_blank" rel="noreferrer">{hi ? "रेल मंत्रालय: मार्च 2026 घोषणा" : "Ministry of Railways: March 2026 announcement"}</a> · <a href="https://contents.irctc.co.in/en/RefundCancellationRules.pdf" target="_blank" rel="noreferrer">{hi ? "IRCTC के प्रकाशित रिफंड नियम" : "IRCTC published refund rules"}</a> · <a href={hi ? "/hi/guides/cancellation-and-refunds" : "/guides/cancellation-and-refunds"}>{hi ? "रिफंड मार्गदर्शिका" : "Refund guide"}</a> · <a href={hi ? "/hi/guides/chart-preparation" : "/guides/chart-preparation"}>{hi ? "चार्ट मार्गदर्शिका" : "Chart guide"}</a></div>}
    {tool.live && localResult && <ResultHelp hi={hi} tool={tool.slug} code={localResult.code || "INVALID_INPUT"} />}
    {localResult && (localResult.tone !== "error" || localResult.code === "NOT_FOUND") && <NextUsefulStep tool={tool.slug} hi={hi} />}
    {providerResult && <div ref={resultRef} tabIndex={-1} aria-label={hi ? "खोज परिणाम" : "Search result"}>
      {liveResultOutcome(tool.slug,providerResult) === "incomplete" && <p role="status" className="lookup-progress">{hi ? "प्रदाता का उत्तर अधूरा है। यात्रा का निर्णय लेने से पहले आधिकारिक सेवा जाँचें। आपकी जानकारी फॉर्म में है; फिर प्रयास कर सकते हैं।" : "The provider response is incomplete. Check the official service before acting. Your details are still in the form if you want to retry."}</p>}
      <RailProviderResult toolSlug={tool.slug} payload={providerResult} hi={hi} search={{from:form.from,to:form.to,date:form.date}} /></div>}
    {(providerResult || localResult) && <ShareTool hi={hi} />}
  </section>;
}


