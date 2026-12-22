"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button, EmptyState, Tabs, Tag, TopBar } from "@/components/ui";
import { ApiError, getAuditLogs, type AuditLogItem } from "@/lib/api";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "bill", label: "Bills" },
  { id: "payment", label: "Payments" },
  { id: "dispute", label: "Disputes" },
  { id: "cheque", label: "Cheques" },
  { id: "challan", label: "Challans" },
  { id: "user", label: "Users" },
];

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setLogs(await getAuditLogs(filter));
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setError("Only the business owner can view the audit log.");
      } else if (err instanceof ApiError && err.status === 401) {
        setError("Please sign in as the owner.");
      } else {
        setError(err instanceof Error ? err.message : "Could not load audit logs.");
      }
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="min-h-screen bg-paper text-ink">
      <TopBar />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 md:px-8 md:py-10">
        <header className="flex flex-col justify-between gap-4 border-b border-rule pb-5 sm:flex-row sm:items-end">
          <div>
            <p className="micro-label mb-2 text-muted">Owner Only · Compliance</p>
            <h1 className="title-mask">
              <span className="page-title title-reveal">Audit Log</span>
            </h1>
          </div>
          <Link href="/profile">
            <Button variant="outline">← Back to Profile</Button>
          </Link>
        </header>

        <Tabs
          ariaLabel="Filter audit log"
          value={filter}
          onChange={setFilter}
          items={FILTERS}
        />

        {error ? (
          <EmptyState title="Access restricted" description={error} />
        ) : loading ? (
          <div className="rounded-[14px] border border-rule bg-sheet px-5 py-10 text-center text-[14px] text-muted">
            Loading audit trail...
          </div>
        ) : logs.length === 0 ? (
          <EmptyState
            title="No audit events yet"
            description="Every override, void, password change, and WhatsApp reminder appears here."
          />
        ) : (
          <div className="divide-y divide-rule overflow-hidden rounded-[14px] border border-rule bg-sheet">
            {logs.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-2 px-5 py-4 sm:flex-row sm:items-start"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Tag
                      tone={
                        item.action.includes("void") || item.action.includes("override")
                          ? "alert"
                          : "cobalt"
                      }
                    >
                      {item.entity_type} · {item.action.replace(/_/g, " ")}
                    </Tag>
                    <span className="text-[12px] text-muted">
                      {item.actor_name}
                      {item.actor_role ? ` (${item.actor_role})` : ""}
                    </span>
                  </div>
                  {item.reason ? (
                    <p className="text-[14px] text-ink">Reason: {item.reason}</p>
                  ) : null}
                  {item.metadata_json ? (
                    <p className="truncate text-[12px] text-muted">
                      {JSON.stringify(item.metadata_json)}
                    </p>
                  ) : null}
                </div>
                <span className="shrink-0 text-[12px] text-muted tabular-nums">
                  {new Date(item.created_at).toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
