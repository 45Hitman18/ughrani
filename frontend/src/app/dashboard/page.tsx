"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { MorningDigestDrawer } from "@/components/MorningDigestDrawer";
import { Button, EmptyState, Toast, TopBar } from "@/components/ui";
import { ApiError, getDashboard, type DashboardResponse } from "@/lib/api";
import {
  formatCommissionFromBps,
  formatDateDDMMMYYYY,
  formatINRFromPaise,
} from "@/lib/format";

import { useI18n } from "@/lib/i18n";

export default function DashboardPage() {
  const { t } = useI18n();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fy, setFy] = useState("all");
  const [digestOpen, setDigestOpen] = useState(false);
  const [toast, setToast] = useState<{
    open: boolean;
    message: string;
    tone: "cobalt" | "alert";
  }>({ open: false, message: "", tone: "cobalt" });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getDashboard(fy);
      setData(res);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Please sign in to view the dashboard.");
      } else {
        setError(err instanceof Error ? err.message : "Could not load dashboard.");
      }
    } finally {
      setLoading(false);
    }
  }, [fy]);

  useEffect(() => {
    load();
  }, [load]);

  const ageingRows = data
    ? [
        { label: "Not Due", amount: data.ageing.not_due, href: "/bills", alert: false },
        { label: "1–30 Days Overdue", amount: data.ageing.days_1_30, href: "/bills", alert: false },
        { label: "31–60 Days Overdue", amount: data.ageing.days_31_60, href: "/bills", alert: false },
        { label: "61–90 Days Overdue", amount: data.ageing.days_61_90, href: "/bills", alert: true },
        { label: "90+ Days Overdue", amount: data.ageing.days_90_plus, href: "/bills", alert: true },
      ]
    : [];

  return (
    <div className="min-h-screen bg-paper text-ink">
      <TopBar
        backHref="/calls"
        backLabel="← Calls"
        wordmark="Ughrani"
        rightLabel={data ? formatDateDDMMMYYYY(data.as_of_date) : "Dashboard"}
      />

      <main className="mx-auto max-w-6xl space-y-6 px-3 py-5 sm:px-4 md:space-y-10 md:px-8 md:py-12">
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-rule pb-4 sm:pb-6">
          <div>
            <p className="micro-label mb-2 text-muted">
              {t("dashboard.eyebrow")}
            </p>
            <h1 className="title-mask">
              <span className="page-title title-reveal">{t("dashboard.title")}</span>
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Financial Year"
              value={fy}
              onChange={(e) => setFy(e.target.value)}
              className="h-[44px] rounded-full border border-rule bg-sheet px-4 text-[13.5px] font-medium text-ink focus:border-cobalt focus:outline-none"
            >
              <option value="all">{t("dashboard.allYears")}</option>
              {(data?.available_fys ?? ["2026-27", "2025-26", "2024-25"]).map((y) => (
                <option key={y} value={y}>
                  FY {y}
                </option>
              ))}
            </select>
            <Button variant="primary" onClick={() => setDigestOpen(true)}>
              {t("dashboard.morningDigest")}
            </Button>
          </div>
        </header>

        {error ? (
          <EmptyState
            title="Unable to load dashboard"
            description={error}
            action={
              <Button variant="outline" onClick={load}>
                Retry
              </Button>
            }
          />
        ) : loading || !data ? (
          <div className="border border-rule bg-sheet px-5 py-12 text-center text-[14px] text-muted">
            Calculating ledger totals...
          </div>
        ) : (
          <>
            {/* Key Figures Grid */}
            <section className="grid grid-cols-2 border-l border-t border-rule bg-sheet lg:grid-cols-3">
              {[
                {
                  label: "Total Outstanding",
                  value: formatINRFromPaise(data.totals.outstanding_paise),
                  note: "Collectible + Disputed",
                  href: "/bills",
                  tone: "text-ink",
                },
                {
                  label: "Collectible",
                  value: formatINRFromPaise(data.totals.collectible_paise),
                  note: "Actionable balance",
                  href: "/bills",
                  tone: "text-cobalt",
                },
                {
                  label: "Disputed",
                  value: formatINRFromPaise(data.totals.disputed_paise),
                  note: "Under review",
                  href: "/bills",
                  tone: data.totals.disputed_paise > 0 ? "text-alert" : "text-ink",
                },
                {
                  label: "Unallocated Advance",
                  value: formatINRFromPaise(data.totals.unallocated_advance_paise),
                  note: "Available to adjust",
                  href: "/payments",
                  tone: "text-ink",
                },
                {
                  label: "Collected This Month",
                  value: formatINRFromPaise(data.totals.collected_this_month_paise),
                  note: "Received receipts",
                  href: "/payments",
                  tone: "text-cobalt",
                },
                {
                  label: "Cheques Due This Week",
                  value: formatINRFromPaise(data.totals.cheques_due_week_paise),
                  note: `${data.totals.cheques_due_week_count} PDC(s) due in 7 days`,
                  href: "/cheques",
                  tone: "text-ink",
                },
              ].map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  className="group block border-b border-r border-rule px-3.5 py-3.5 transition-colors duration-150 ease-editorial hover:bg-paper sm:px-5 sm:py-6"
                >
                  <p className="micro-label text-muted group-hover:text-cobalt">
                    {item.label}
                  </p>
                  <p
                    className={`mt-1.5 font-serif text-[clamp(19px,5vw,42px)] font-normal leading-none tracking-[-0.02em] tabular-nums sm:mt-2.5 ${item.tone}`}
                  >
                    {item.value}
                  </p>
                  <p className="mt-1.5 text-[11px] text-muted sm:mt-2 sm:text-[12px]">{item.note} →</p>
                </Link>
              ))}
            </section>

            {/* Ageing (Rule-separated rows, no pie charts) */}
            <section className="space-y-3">
              <h2 className="micro-label text-muted">Ageing Breakdown</h2>
              <div className="divide-y divide-rule border border-rule bg-sheet">
                {ageingRows.map((row) => (
                  <Link
                    key={row.label}
                    href={row.href}
                    className="flex items-baseline justify-between gap-3 px-3.5 py-2.5 transition-colors duration-150 ease-editorial hover:bg-paper sm:px-5 sm:py-4"
                  >
                    <span className="min-w-0 text-[13px] text-ink sm:text-[15px]">{row.label}</span>
                    <span
                      className={`shrink-0 font-serif text-[18px] leading-none tabular-nums sm:text-[26px] ${
                        row.alert && row.amount > 0 ? "text-alert" : "text-ink"
                      }`}
                    >
                      {formatINRFromPaise(row.amount)}
                    </span>
                  </Link>
                ))}
              </div>
            </section>

            {/* Top 10 Buyers by Stuck Amount */}
            <section className="space-y-3">
              <h2 className="micro-label text-muted">
                Top 10 Buyers by Stuck Amount
              </h2>
              {data.top_buyers.length === 0 ? (
                <EmptyState
                  title="No stuck balances"
                  description="Buyers with outstanding balances will be ranked here."
                />
              ) : (
                <div className="divide-y divide-rule border border-rule bg-sheet">
                  {data.top_buyers.map((buyer, idx) => (
                    <Link
                      key={buyer.buyer_id}
                      href={`/parties/${buyer.buyer_id}`}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors duration-150 ease-editorial hover:bg-paper sm:px-5 sm:py-3.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-serif text-[16px] leading-tight text-ink sm:text-[20px]">
                          <span className="mr-1.5 font-sans text-[10px] font-semibold text-muted tabular-nums sm:mr-2 sm:text-[11px]">
                            {idx + 1}.
                          </span>
                          {buyer.buyer_name}
                        </p>
                        <p className="truncate text-[11px] text-muted sm:text-[12px]">
                          {buyer.city ?? "—"}
                          {buyer.overdue_paise > 0
                            ? ` · Overdue ${formatINRFromPaise(buyer.overdue_paise)}`
                            : ""}
                        </p>
                      </div>
                      <span className="shrink-0 font-serif text-[17px] leading-none tabular-nums text-ink sm:text-[24px]">
                        {formatINRFromPaise(buyer.stuck_paise)}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            {/* Broker-wise Outstanding & Commission Due */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="micro-label text-muted">
                  Broker-Wise Outstanding &amp; Commission Due
                </h2>
                <span className="text-[11px] text-muted sm:text-[12px]">
                  Commission earned only on money actually collected
                </span>
              </div>
              {data.brokers.length === 0 ? (
                <EmptyState
                  title="No broker-linked bills yet"
                  description="Assign a broker (dalal) on parties or bills to track commission due."
                />
              ) : (
                <div className="divide-y divide-rule border border-rule bg-sheet">
                  {data.brokers.map((broker) => (
                    <Link
                      key={broker.broker_id}
                      href={`/parties/${broker.broker_id}`}
                      className="block space-y-2 px-3.5 py-3 transition-colors duration-150 ease-editorial hover:bg-paper sm:grid sm:grid-cols-[1fr_auto_auto_auto] sm:items-baseline sm:gap-8 sm:space-y-0 sm:px-5 sm:py-4"
                    >
                      <div>
                        <p className="font-serif text-[17px] leading-tight text-ink sm:text-[20px]">
                          {broker.broker_name}
                        </p>
                        <p className="text-[11px] text-muted sm:text-[12px]">
                          Rate: {formatCommissionFromBps(broker.commission_bps)}
                        </p>
                      </div>
                      <div className="grid grid-cols-3 gap-2 sm:contents">
                        <div className="sm:text-right">
                          <p className="micro-label text-muted">Outstanding</p>
                          <p className="font-serif text-[15px] leading-tight tabular-nums sm:text-[22px] sm:leading-none">
                            {formatINRFromPaise(broker.outstanding_paise)}
                          </p>
                        </div>
                        <div className="sm:text-right">
                          <p className="micro-label text-muted">Collected</p>
                          <p className="font-serif text-[15px] leading-tight tabular-nums sm:text-[22px] sm:leading-none">
                            {formatINRFromPaise(broker.collected_paise)}
                          </p>
                        </div>
                        <div className="sm:text-right">
                          <p className="micro-label text-muted">Comm. Due</p>
                          <p className="font-serif text-[15px] leading-tight tabular-nums text-cobalt sm:text-[22px] sm:leading-none">
                            {formatINRFromPaise(broker.commission_due_paise)}
                          </p>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <MorningDigestDrawer
        open={digestOpen}
        onClose={() => setDigestOpen(false)}
        onNotify={(message, tone) =>
          setToast({ open: true, message, tone: tone ?? "cobalt" })
        }
      />
      <Toast
        open={toast.open}
        message={toast.message}
        tone={toast.tone}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />
    </div>
  );
}
