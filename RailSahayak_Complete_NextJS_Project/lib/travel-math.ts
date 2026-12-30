// Calculate in paise for one seat. Never apply the percentage twice.
export function estimateRefund(
  fare: string,
  refund: number,
  fee: number,
  fixed: number,
) {
  if (
    !/^\d{1,7}(?:\.\d{1,2})?$/.test(fare) ||
    Number(fare) <= 0 ||
    ![refund, fee, fixed].every((n) => Number.isFinite(n) && n >= 0) ||
    Math.abs(refund + fee - 100) > 0.001
  )
    return null;
  const paid = Math.round(Number(fare) * 100);
  const charge = Math.min(
    paid,
    Math.round((paid * fee) / 100) + Math.round(fixed * 100),
  );
  return { refund: (paid - charge) / 100, fee: charge / 100 };
}
export function price(value: unknown) {
  if (
    typeof value !== "number" &&
    !(typeof value === "string" && /^\d+(\.\d+)?$/.test(value))
  )
    return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}
export function futureDeparture(
  date: string,
  time: string | undefined,
  now = Date.now(),
) {
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(time)) return false;
  return Date.parse(date + "T" + time + "+05:30") > now;
}
