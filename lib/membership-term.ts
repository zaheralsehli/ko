export const terms = [[1, "شهر"], [2, "شهران"], [3, "٣ أشهر"], [6, "٦ أشهر"], [12, "سنة"]] as const;

// Date-only arithmetic: clamp to the final day rather than spilling into the next month.
export function membershipQuote(today: string, renewal: string | null, months: number, price: number) {
  if (!terms.some(([value]) => value === months)) throw new RangeError("Invalid term");
  const base = renewal && renewal > today ? renewal : today;
  const [year, month, day] = base.split("-").map(Number);
  const last = new Date(Date.UTC(year, month + months, 0));
  last.setUTCDate(Math.min(day, last.getUTCDate()));
  const cents = Math.round(Number(price) * 100);
  return {
    base,
    endDate: last.toISOString().slice(0, 10),
    amount: cents > 0 && Number.isSafeInteger(cents * months) ? String(cents * months / 100) : "",
  };
}
