"use client";
import { useState } from "react";
import { estimateRefund } from "@/lib/travel-math";
import s from "./planning.module.css";
export function Estimate({ hi }: { hi: boolean }) {
  const [v, set] = useState(["", "", "0"]);
  const fee = Number(v[1]),
    result = v.every((x) => /^\d+(\.\d{1,2})?$/.test(x))
      ? estimateRefund(v[0], 100 - fee, fee, Number(v[2]))
      : null;
  return (
    <div className={s.box}>
      {(hi
        ? ["एक सीट का किराया ₹", "कटौती %", "अतिरिक्त निश्चित शुल्क ₹"]
        : ["Fare per seat ₹", "Cancellation charge %", "Additional fixed fee ₹"]
      ).map((label, i) => (
        <div key={i}>
          <label>
            {label}
            <input
              inputMode="decimal"
              maxLength={10}
              value={v[i]}
              onChange={(e) =>
                set(v.map((x, j) => (i === j ? e.target.value : x)))
              }
            />
          </label>
        </div>
      ))}
      <strong aria-live="polite">
        {result
          ? (hi ? "अनुमानित रिफंड" : "Estimated refund") +
            " ₹" +
            result.refund.toFixed(2) +
            " · " +
            (hi ? "कटौती" : "Charges") +
            " ₹" +
            result.fee.toFixed(2)
          : hi
            ? "किराया और 0 से 100 के बीच कटौती भरें।"
            : "Enter a positive fare and a charge from 0 to 100%."}
      </strong>
    </div>
  );
}
