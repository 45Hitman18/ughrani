export function formatINRFromPaise(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return "—";
  const sign = paise < 0 ? "-" : "";
  const absPaise = Math.abs(paise);
  const rupees = Math.trunc(absPaise / 100);
  const rem = absPaise % 100;
  const formatted = rupees.toLocaleString("en-IN");
  if (rem === 0) return `${sign}₹${formatted}`;
  return `${sign}₹${formatted}.${String(rem).padStart(2, "0")}`;
}

export function formatRupeesInputFromPaise(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return "";
  const rupees = Math.trunc(paise / 100);
  return String(rupees);
}

/**
 * Parse a rupee input string into integer paise using string math (no floats).
 */
export function parseRupeesToPaise(raw: string): number | null {
  const cleaned = raw.replace(/[,₹\s]/g, "").trim();
  if (!cleaned) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error("Enter a valid rupee amount");
  }
  const [intPart, decPart = ""] = cleaned.split(".");
  const paiseStr = decPart.padEnd(2, "0");
  return Number(intPart) * 100 + Number(paiseStr);
}

/**
 * Format integer basis points (e.g. 150 -> "1.5%").
 */
export function formatCommissionFromBps(bps: number | null | undefined): string {
  if (bps === null || bps === undefined) return "—";
  const whole = Math.trunc(bps / 100);
  const frac = bps % 100;
  if (frac === 0) return `${whole}%`;
  const trimmedFrac = String(frac).padStart(2, "0").replace(/0+$/, "");
  return `${whole}.${trimmedFrac}%`;
}

export function formatCommissionInputFromBps(bps: number | null | undefined): string {
  if (bps === null || bps === undefined) return "";
  const whole = Math.trunc(bps / 100);
  const frac = bps % 100;
  if (frac === 0) return String(whole);
  const trimmedFrac = String(frac).padStart(2, "0").replace(/0+$/, "");
  return `${whole}.${trimmedFrac}`;
}

/**
 * Parse a percentage string into integer basis points using string math (no floats).
 */
export function parsePercentToBps(raw: string): number | null {
  const cleaned = raw.replace(/[%\s]/g, "").trim();
  if (!cleaned) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error("Enter a valid commission % (up to 2 decimals)");
  }
  const [intPart, decPart = ""] = cleaned.split(".");
  const fracStr = decPart.padEnd(2, "0");
  const bps = Number(intPart) * 100 + Number(fracStr);
  if (bps > 10000) throw new Error("Commission % cannot exceed 100%");
  return bps;
}

export const PARTY_TYPE_LABELS: Record<string, string> = {
  buyer: "Buyer",
  broker: "Broker",
  job_worker: "Job-Work Mill",
};

export const LANGUAGE_LABELS: Record<string, string> = {
  en: "English",
  hi: "Hindi (हिन्दी)",
  gu: "Gujarati (ગુજરાતી)",
};

/**
 * Format an ISO YYYY-MM-DD date string as "DD MMM YYYY" in Asia/Kolkata.
 */
export function formatDateDDMMMYYYY(isoDate: string | null | undefined): string {
  if (!isoDate) return "—";
  const parts = isoDate.slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const [year, month, day] = parts;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt
    .toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
}

/**
 * Return today's date as YYYY-MM-DD in Asia/Kolkata.
 */
export function todayISTIso(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}
