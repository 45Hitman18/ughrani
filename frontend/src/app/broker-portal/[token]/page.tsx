"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/ui/EmptyState";
import { Tag } from "@/components/ui/Tag";
import { getPublicBrokerPortal, type PublicBrokerPortal } from "@/lib/api";
import {
  formatCommissionFromBps,
  formatDateDDMMMYYYY,
  formatINRFromPaise,
} from "@/lib/format";

export default function PublicBrokerPortalPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "";
  const [data, setData] = useState<PublicBrokerPortal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    getPublicBrokerPortal(token)
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Portal unavailable");
      })
      .finally(() => setLoading(false));
  }, [token]);

  return (
    <div className="min-h-screen bg-paper text-ink px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-[980px] space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-rule pb-4">
          <div>
            <p className="font-serif italic text-2xl text-cobalt">Ughrani</p>
            <p className="micro-label text-muted">
              Broker Portal · Read-Only
            </p>
          </div>
          {data && (
            <div className="text-right">
              <p className="font-serif text-xl">{data.broker.name}</p>
              <p className="text-xs text-muted">
                {data.business.name}
                {data.business.city ? ` · ${data.business.city}` : ""}
              </p>
            </div>
          )}
        </div>

        {loading ? (
          <p className="py-12 text-center text-sm text-muted">Loading portal...</p>
        ) : error || !data ? (
          <EmptyState
            title="Broker Portal Unavailable"
            description={error || "This link may have expired or been revoked."}
          />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="border border-rule bg-sheet p-4">
                <p className="micro-label text-muted">Commission Rate</p>
                <p className="mt-1 font-serif text-2xl tabular-nums">
                  {formatCommissionFromBps(data.commission.commission_bps)}
                </p>
              </div>
              <div className="border border-rule bg-sheet p-4">
                <p className="micro-label text-muted">Earned (Collected)</p>
                <p className="mt-1 font-serif text-2xl tabular-nums">
                  {formatINRFromPaise(data.commission.commission_earned_paise)}
                </p>
              </div>
              <div className="border border-rule bg-sheet p-4">
                <p className="micro-label text-muted">Paid Out</p>
                <p className="mt-1 font-serif text-2xl tabular-nums">
                  {formatINRFromPaise(data.commission.commission_paid_paise)}
                </p>
              </div>
              <div className="border border-cobalt bg-sheet p-4">
                <p className="micro-label text-cobalt">Commission Due</p>
                <p className="mt-1 font-serif text-2xl tabular-nums text-cobalt">
                  {formatINRFromPaise(data.commission.commission_due_paise)}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="micro-label text-alert">
                Overdue Bills ({data.overdue_bills.length})
              </h2>
              {data.overdue_bills.length === 0 ? (
                <EmptyState
                  title="No overdue bills"
                  description="All assigned buyers are currently within credit days."
                />
              ) : (
                <div className="overflow-x-auto border border-rule bg-sheet">
                  <table className="w-full text-left text-sm tabular-nums">
                    <thead className="border-b border-rule text-[11px] font-semibold uppercase tracking-[0.09em] text-muted">
                      <tr>
                        <th className="px-3 py-2.5">Buyer</th>
                        <th className="px-3 py-2.5">Bill #</th>
                        <th className="px-3 py-2.5">Due Date</th>
                        <th className="px-3 py-2.5">Overdue</th>
                        <th className="px-3 py-2.5 text-right">Collectible</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.overdue_bills.map((b) => (
                        <tr key={b.bill_number} className="border-b border-rule/30">
                          <td className="px-3 py-2">
                            <p className="font-medium text-ink">{b.buyer_name}</p>
                            {b.buyer_phone && (
                              <a
                                href={`tel:${b.buyer_phone}`}
                                className="text-xs text-cobalt hover:underline"
                              >
                                {b.buyer_phone}
                              </a>
                            )}
                          </td>
                          <td className="px-3 py-2">{b.bill_number}</td>
                          <td className="px-3 py-2">{b.due_date}</td>
                          <td className="px-3 py-2">
                            <Tag tone="alert">{b.overdue_days}d overdue</Tag>
                          </td>
                          <td className="px-3 py-2 text-right font-medium">
                            {formatINRFromPaise(b.collectible_paise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {data.open_bills.length > 0 && (
              <div className="space-y-3">
                <h2 className="micro-label text-muted">
                  Not Yet Due ({data.open_bills.length})
                </h2>
                <div className="overflow-x-auto border border-rule bg-sheet">
                  <table className="w-full text-left text-sm tabular-nums">
                    <thead className="border-b border-rule text-[11px] font-semibold uppercase tracking-[0.09em] text-muted">
                      <tr>
                        <th className="px-3 py-2.5">Buyer</th>
                        <th className="px-3 py-2.5">Bill #</th>
                        <th className="px-3 py-2.5">Due Date</th>
                        <th className="px-3 py-2.5 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.open_bills.map((b) => (
                        <tr key={b.bill_number} className="border-b border-rule/30">
                          <td className="px-3 py-2 font-medium">{b.buyer_name}</td>
                          <td className="px-3 py-2">{b.bill_number}</td>
                          <td className="px-3 py-2">{b.due_date}</td>
                          <td className="px-3 py-2 text-right">
                            {formatINRFromPaise(b.collectible_paise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <p className="text-center text-xs text-muted">
              Scoped read-only link · expires{" "}
              {formatDateDDMMMYYYY(data.expires_at.slice(0, 10))}.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
