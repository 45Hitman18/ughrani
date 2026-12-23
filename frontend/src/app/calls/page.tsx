"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Button,
  Drawer,
  EmptyState,
  Field,
  Stat,
  Tag,
  Toast,
  TopBar,
} from "@/components/ui";
import {
  ApiError,
  getCallList,
  logFollowUpCall,
  type CallListItem,
} from "@/lib/api";
import {
  formatDateDDMMMYYYY,
  formatINRFromPaise,
  formatRupeesInputFromPaise,
  parseRupeesToPaise,
  todayISTIso,
} from "@/lib/format";
import { useI18n } from "@/lib/i18n";

function getQuickDates() {
  const today = todayISTIso();
  const [y, m, d] = today.split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));

  const add = (days: number) => {
    const dt = new Date(base);
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
  };

  // Next Monday (1..7 days ahead)
  const weekday = base.getUTCDay(); // 0=Sun, 1=Mon
  const daysToMonday = weekday === 0 ? 1 : 8 - weekday;

  return {
    tomorrow: add(1),
    monday: add(daysToMonday),
    in7Days: add(7),
  };
}

function tierTagTone(item: CallListItem): "alert" | "cobalt" | "default" {
  if (item.is_broken_promise || item.rank_tier === "90_plus") return "alert";
  if (item.rank_tier === "60_plus" || item.follow_up_today) return "cobalt";
  return "default";
}

export default function HomePage() {
  const { t } = useI18n();
  const [rows, setRows] = useState<CallListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 10-second Call Log drawer state
  const [active, setActive] = useState<CallListItem | null>(null);
  const [spokeTo, setSpokeTo] = useState<"buyer" | "broker">("buyer");
  const [outcome, setOutcome] = useState<"promised" | "dispute" | "no_answer">("promised");
  const [promisedAmount, setPromisedAmount] = useState("");
  const [promisedDate, setPromisedDate] = useState("");
  const [nextFollowUpDate, setNextFollowUpDate] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [toast, setToast] = useState<{
    open: boolean;
    message: string;
    tone: "cobalt" | "alert";
  }>({ open: false, message: "", tone: "cobalt" });

  const quickDates = getQuickDates();

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getCallList();
      setRows(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Please sign in to see today's ranked call list.");
      } else {
        setError(err instanceof Error ? err.message : "Could not load call list.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  function openLogCall(item: CallListItem) {
    setActive(item);
    setSpokeTo("buyer");
    setOutcome("promised");
    setPromisedAmount(
      item.collectible_paise > 0 ? formatRupeesInputFromPaise(item.collectible_paise) : "",
    );
    setPromisedDate(quickDates.tomorrow);
    setNextFollowUpDate(quickDates.tomorrow);
    setFormError(null);
  }

  async function handleSaveCall(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    setFormError(null);

    let amountPaise: number | null = null;
    if (outcome === "promised") {
      try {
        amountPaise = parseRupeesToPaise(promisedAmount);
      } catch (err) {
        setFormError(err instanceof Error ? err.message : "Enter a valid promised amount.");
        return;
      }
      if (!amountPaise || amountPaise <= 0) {
        setFormError("Enter the promised amount.");
        return;
      }
    }

    setSubmitting(true);
    try {
      await logFollowUpCall({
        buyer_id: active.buyer_id,
        spoke_to: spokeTo,
        outcome,
        promised_amount_paise: outcome === "promised" ? amountPaise : null,
        promised_date: outcome === "promised" ? promisedDate || null : null,
        next_follow_up_date: nextFollowUpDate || null,
      });
      const buyerName = active.buyer_name;
      setActive(null);
      setToast({
        open: true,
        message: `Call logged for ${buyerName}.`,
        tone: "cobalt",
      });
      await loadList();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save call log.");
    } finally {
      setSubmitting(false);
    }
  }

  const totalCollectible = rows.reduce((acc, r) => acc + r.collectible_paise, 0);
  const brokenCount = rows.filter((r) => r.is_broken_promise).length;

  return (
    <div className="min-h-screen bg-paper text-ink">
      <TopBar
        backHref="/parties"
        backLabel="Parties"
        wordmark="Ughrani"
        rightLabel={formatDateDDMMMYYYY(todayISTIso())}
      />

      <main className="mx-auto max-w-6xl space-y-5 px-3 py-5 sm:px-4 md:space-y-8 md:px-8 md:py-12">
        {/* Header */}
        <section className="border-b border-rule pb-4 sm:pb-6">
          <p className="micro-label mb-1.5 text-muted sm:mb-2">
            {t("calls.eyebrow")}
          </p>
          <h1 className="title-mask">
            <span className="page-title title-reveal">{t("calls.title")}</span>
          </h1>
        </section>

        {/* Summary stats */}
        {!error && !loading ? (
          <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
            <Stat
              className="col-span-2 sm:col-span-1"
              label={t("calls.totalCollectible")}
              value={formatINRFromPaise(totalCollectible)}
              note="Excludes disputed money"
              tone="cobalt"
            />
            <Stat
              label={t("calls.buyersToCall")}
              value={String(rows.length)}
              note="Ranked by urgency"
            />
            <Stat
              label={t("calls.brokenPromises")}
              value={String(brokenCount)}
              note="Past promised date"
              tone={brokenCount > 0 ? "alert" : "default"}
            />
          </section>
        ) : null}

        {/* Ranked Call List */}
        {error ? (
          <EmptyState
            title={
              error.toLowerCase().includes("sign in")
                ? "Sign in to view today's call list"
                : "Backend API not reachable"
            }
            description={
              error.toLowerCase().includes("sign in")
                ? error
                : `${error} — make sure FastAPI is running on http://localhost:8000 (with COOKIE_SECURE=false in backend/.env).`
            }
            action={
              <div className="flex flex-wrap justify-center gap-3">
                <Link href="/login">
                  <Button variant="primary">Sign In / Sign Up</Button>
                </Link>
                <Button variant="outline" onClick={loadList}>
                  Retry
                </Button>
              </div>
            }
          />
        ) : loading ? (
          <div className="border border-rule bg-sheet px-5 py-10 text-center text-[14px] text-muted">
            Ranking today&apos;s calls...
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="All clear for today"
            description="No buyers have collectible balances or follow-ups scheduled for today."
            action={
              <Link href="/bills">
                <Button variant="primary">Go to Bills</Button>
              </Link>
            }
          />
        ) : (
          <div className="divide-y divide-rule border border-rule bg-sheet">
            {rows.map((item, idx) => (
              <div
                key={item.buyer_id}
                className="flex flex-col justify-between gap-2.5 p-3.5 md:flex-row md:items-center md:gap-4 md:p-5"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="micro-label text-muted tabular-nums">
                      #{idx + 1}
                    </span>
                    <Tag tone={tierTagTone(item)}>{item.reason}</Tag>
                    {item.follow_up_today && item.reason !== "Follow-up today" ? (
                      <Tag tone="cobalt">Follow-up Today</Tag>
                    ) : null}
                  </div>

                  <div className="flex items-baseline justify-between gap-3 md:block">
                    <Link
                      href={`/parties/${item.buyer_id}`}
                      className="min-w-0 truncate font-serif text-[18px] leading-tight text-ink hover:text-cobalt hover:underline md:block md:text-[24px]"
                    >
                      {item.buyer_name}
                    </Link>
                    <p
                      className={`shrink-0 font-serif text-[18px] leading-none tabular-nums md:hidden ${
                        item.is_broken_promise ? "text-alert" : "text-ink"
                      }`}
                    >
                      {formatINRFromPaise(item.collectible_paise)}
                    </p>
                  </div>

                  <p className="text-[11.5px] leading-snug text-muted md:text-[13px]">
                    {[item.buyer_city, item.broker_name ? `Dalal: ${item.broker_name}` : "Direct"]
                      .filter(Boolean)
                      .join(" · ")}
                    {item.last_promise_date && item.last_promise_amount_paise ? (
                      <span className={item.is_broken_promise ? " text-alert" : ""}>
                        {" "}
                        · Last promise: {formatINRFromPaise(item.last_promise_amount_paise)} on{" "}
                        {formatDateDDMMMYYYY(item.last_promise_date)}
                      </span>
                    ) : null}
                  </p>
                </div>

                <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center md:shrink-0 md:gap-3">
                  <div className="hidden text-right md:mr-2 md:block">
                    <p className="micro-label text-muted">Collectible</p>
                    <p
                      className={`font-serif text-[28px] leading-none tabular-nums ${
                        item.is_broken_promise ? "text-alert" : "text-ink"
                      }`}
                    >
                      {formatINRFromPaise(item.collectible_paise)}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5 md:gap-2">
                    {item.buyer_phone ? (
                      <a
                        href={`tel:${item.buyer_phone}`}
                        className="inline-flex h-[38px] items-center justify-center rounded-full border border-rule px-3 text-[12px] font-medium text-ink transition-colors duration-150 ease-editorial hover:border-cobalt hover:text-cobalt md:h-[44px] md:px-3.5 md:text-[13px]"
                      >
                        {t("calls.callBuyer")}
                      </a>
                    ) : null}
                    {item.broker_phone ? (
                      <a
                        href={`tel:${item.broker_phone}`}
                        className="inline-flex h-[38px] items-center justify-center rounded-full border border-rule px-3 text-[12px] font-medium text-ink transition-colors duration-150 ease-editorial hover:border-cobalt hover:text-cobalt md:h-[44px] md:px-3.5 md:text-[13px]"
                      >
                        {t("calls.callBroker")}
                      </a>
                    ) : null}
                    <Button
                      variant="primary"
                      className="!h-[38px] !px-3.5 !text-[12px] md:!h-[44px] md:!px-5 md:!text-[13.5px]"
                      onClick={() => openLogCall(item)}
                    >
                      {t("calls.logCall")}
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* 10-Second Call Log Drawer */}
      <Drawer
        open={active !== null}
        onClose={() => setActive(null)}
        subtitle="10-Second Call Log"
        title={active?.buyer_name ?? ""}
      >
        <form onSubmit={handleSaveCall} className="space-y-5">
          {/* Spoke to */}
          <div className="space-y-2">
            <p className="micro-label text-ink">Spoke To</p>
            <div className="grid grid-cols-2 gap-2.5">
              {(["buyer", "broker"] as const).map((target) => (
                <button
                  key={target}
                  type="button"
                  onClick={() => setSpokeTo(target)}
                  className={`h-[48px] rounded-[2px] border text-[14px] font-medium capitalize transition-colors ${
                    spokeTo === target
                      ? "border-cobalt bg-cobalt text-white"
                      : "border-rule bg-paper text-ink hover:border-cobalt"
                  }`}
                >
                  {target}
                </button>
              ))}
            </div>
          </div>

          {/* Outcome */}
          <div className="space-y-2">
            <p className="micro-label text-ink">Outcome</p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: "promised", label: "Promised" },
                { id: "dispute", label: "Dispute" },
                { id: "no_answer", label: "No Answer" },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    setOutcome(opt.id as "promised" | "dispute" | "no_answer")
                  }
                  className={`h-[48px] rounded-[2px] border text-[13px] font-medium transition-colors ${
                    outcome === opt.id
                      ? "border-cobalt bg-cobalt text-white"
                      : "border-rule bg-paper text-ink hover:border-cobalt"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Promised amount & date */}
          {outcome === "promised" ? (
            <div className="space-y-3 border border-rule bg-paper p-3.5">
              <Field
                label="Promised Amount (₹)"
                inputMode="decimal"
                required
                value={promisedAmount}
                onChange={(e) => setPromisedAmount(e.target.value)}
                placeholder="e.g. 50000"
              />
              <Field
                label="Promised Date"
                type="date"
                value={promisedDate}
                onChange={(e) => setPromisedDate(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                {[
                  { label: "Tomorrow", value: quickDates.tomorrow },
                  { label: "Monday", value: quickDates.monday },
                  { label: "In 7 days", value: quickDates.in7Days },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => setPromisedDate(chip.value)}
                    className={`h-[36px] rounded-[2px] border px-3 micro-label transition-colors ${
                      promisedDate === chip.value
                        ? "border-cobalt bg-cobalt text-white"
                        : "border-rule bg-sheet text-ink hover:border-cobalt"
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Next follow-up date */}
          <div className="space-y-2">
            <Field
              label="Next Follow-Up Date"
              type="date"
              value={nextFollowUpDate}
              onChange={(e) => setNextFollowUpDate(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              {[
                { label: "Tomorrow", value: quickDates.tomorrow },
                { label: "Monday", value: quickDates.monday },
                { label: "In 7 days", value: quickDates.in7Days },
              ].map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => setNextFollowUpDate(chip.value)}
                  className={`h-[36px] rounded-[2px] border px-3 micro-label transition-colors ${
                    nextFollowUpDate === chip.value
                      ? "border-cobalt bg-cobalt text-white"
                      : "border-rule bg-sheet text-ink hover:border-cobalt"
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          {formError ? <p className="text-[13px] text-alert">{formError}</p> : null}

          <div className="flex gap-3 pt-2">
            <Button type="submit" variant="primary" fullWidth disabled={submitting}>
              {submitting ? "Saving..." : "Save Call Log"}
            </Button>
            <Button variant="outline" onClick={() => setActive(null)}>
              Cancel
            </Button>
          </div>
        </form>
      </Drawer>

      <Toast
        open={toast.open}
        message={toast.message}
        tone={toast.tone}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />
    </div>
  );
}
