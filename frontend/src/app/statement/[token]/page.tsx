"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { getPublicStatement, PublicStatement } from "@/lib/api";
import { formatDateDDMMMYYYY, formatINRFromPaise } from "@/lib/format";

export default function PublicStatementPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "";
  const [data, setData] = useState<PublicStatement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    getPublicStatement(token)
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Statement unavailable");
      })
      .finally(() => setLoading(false));
  }, [token]);

  return (
    <div className="min-h-screen bg-[var(--paper)] text-[var(--ink)] px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-[960px] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule)] pb-4 print:border-b-2">
          <div>
            <p className="font-serif italic text-2xl text-[var(--cobalt)]">Ughrani</p>
            <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
              Read-Only Khata Statement
            </p>
          </div>
          {data && (
            <Button
              type="button"
              variant="outline"
              onClick={() => window.print()}
              className="print:hidden"
            >
              Print / Save PDF
            </Button>
          )}
        </div>

        {loading ? (
          <p className="py-12 text-center text-sm text-[var(--muted)]">
            Loading statement...
          </p>
        ) : error || !data ? (
          <EmptyState
            title="Statement Unavailable"
            description={error || "This link may have expired or been revoked."}
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 border border-[var(--rule)] bg-[var(--sheet)] p-5 sm:grid-cols-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
                  From
                </p>
                <p className="font-serif text-2xl">{data.business.name}</p>
                {data.business.city && (
                  <p className="text-sm text-[var(--muted)]">{data.business.city}</p>
                )}
              </div>
              <div className="sm:text-right">
                <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
                  Account / Party
                </p>
                <p className="font-serif text-2xl">{data.party.name}</p>
                <p className="text-sm text-[var(--muted)]">
                  {[data.party.contact_person, data.party.city]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {data.broker_name && (
                  <p className="text-xs text-[var(--muted)]">
                    Broker: {data.broker_name}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="border border-[var(--rule)] bg-[var(--sheet)] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
                  Total Billed
                </p>
                <p className="mt-1 font-serif text-2xl tabular-nums">
                  {formatINRFromPaise(data.summary.total_billed_paise)}
                </p>
              </div>
              <div className="border border-[var(--rule)] bg-[var(--sheet)] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
                  Paid
                </p>
                <p className="mt-1 font-serif text-2xl tabular-nums">
                  {formatINRFromPaise(data.summary.paid_paise)}
                </p>
              </div>
              <div className="border border-[var(--rule)] bg-[var(--sheet)] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
                  Disputed
                </p>
                <p className="mt-1 font-serif text-2xl tabular-nums">
                  {formatINRFromPaise(data.summary.disputed_paise)}
                </p>
              </div>
              <div className="border border-[var(--cobalt)] bg-[var(--sheet)] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--cobalt)]">
                  Closing Balance
                </p>
                <p className="mt-1 font-serif text-2xl tabular-nums text-[var(--cobalt)]">
                  {formatINRFromPaise(data.summary.closing_balance_paise)}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto border border-[var(--rule)] bg-[var(--sheet)]">
              <table className="w-full text-left text-sm tabular-nums">
                <thead className="border-b border-[var(--rule)] text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
                  <tr>
                    <th className="px-3 py-2.5">Date</th>
                    <th className="px-3 py-2.5">Particulars</th>
                    <th className="px-3 py-2.5 text-right">Debit</th>
                    <th className="px-3 py-2.5 text-right">Credit</th>
                    <th className="px-3 py-2.5 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {data.entries.map((e, i) => (
                    <tr key={`${e.date}-${i}`} className="border-b border-[var(--rule)]/30">
                      <td className="whitespace-nowrap px-3 py-2">{e.date}</td>
                      <td className="px-3 py-2">{e.label}</td>
                      <td className="px-3 py-2 text-right">
                        {e.debit_paise > 0 ? formatINRFromPaise(e.debit_paise) : "—"}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {e.credit_paise > 0 ? formatINRFromPaise(e.credit_paise) : "—"}
                      </td>
                      <td className="px-3 py-2 text-right font-medium">
                        {formatINRFromPaise(e.balance_paise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="text-center text-xs text-[var(--muted)]">
              This read-only link expires on {formatDateDDMMMYYYY(data.expires_at.slice(0, 10))}.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
