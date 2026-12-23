"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Button,
  DataTable,
  Drawer,
  EmptyState,
  Field,
  Tabs,
  Tag,
  Toast,
  TopBar,
  type Column,
} from "@/components/ui";
import { PartyForm } from "@/components/parties/PartyForm";
import {
  ApiError,
  createParty,
  listParties,
  updateParty,
  type Party,
  type PartyPayload,
} from "@/lib/api";
import {
  formatCommissionFromBps,
  formatINRFromPaise,
  PARTY_TYPE_LABELS,
} from "@/lib/format";
import { useI18n } from "@/lib/i18n";

export default function PartiesPage() {
  const { t } = useI18n();
  const [parties, setParties] = useState<Party[]>([]);
  const [allBrokers, setAllBrokers] = useState<Party[]>([]);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<Party | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{
    open: boolean;
    message: string;
    tone: "cobalt" | "alert";
  }>({ open: false, message: "", tone: "cobalt" });

  const loadBrokers = useCallback(async () => {
    try {
      const data = await listParties({ party_type: "broker" });
      setAllBrokers(data);
    } catch {
      // handled by main list loader
    }
  }, []);

  const loadParties = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listParties({ search, party_type: typeFilter });
      setParties(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Please sign in to view your business parties.");
      } else {
        setError(err instanceof Error ? err.message : "Could not load parties.");
      }
    } finally {
      setLoading(false);
    }
  }, [search, typeFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadParties();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadParties]);

  useEffect(() => {
    loadBrokers();
  }, [loadBrokers]);

  const brokerNameById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const b of allBrokers) map[b.id] = b.name;
    return map;
  }, [allBrokers]);

  async function handleCreate(payload: PartyPayload) {
    setSubmitting(true);
    try {
      const created = await createParty(payload);
      setAddOpen(false);
      setToast({
        open: true,
        message: `${created.name} added.`,
        tone: "cobalt",
      });
      await Promise.all([loadParties(), loadBrokers()]);
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not add party.",
        tone: "alert",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdate(payload: PartyPayload) {
    if (!editing) return;
    setSubmitting(true);
    try {
      const { credit_limit_paise: _, ...editable } = payload;
      const updated = await updateParty(editing.id, editable);
      setEditing(null);
      setToast({
        open: true,
        message: `${updated.name} updated.`,
        tone: "cobalt",
      });
      await Promise.all([loadParties(), loadBrokers()]);
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not update party.",
        tone: "alert",
      });
    } finally {
      setSubmitting(false);
    }
  }

  const columns: Column<Party>[] = [
    {
      key: "name",
      header: "Firm & Contact",
      render: (p) => (
        <div>
          <Link
            href={`/parties/${p.id}`}
            onClick={(e) => e.stopPropagation()}
            className="font-serif text-[19px] leading-tight text-ink hover:text-cobalt hover:underline"
          >
            {p.name}
          </Link>
          <p className="text-[12px] text-muted">
            {[p.contact_person, p.city].filter(Boolean).join(" · ") || "—"}
          </p>
        </div>
      ),
    },
    {
      key: "types",
      header: "Type",
      render: (p) => (
        <div className="flex flex-wrap justify-end gap-1.5 md:justify-start">
          {p.party_types.map((t) => (
            <Tag key={t} tone={t === "broker" ? "cobalt" : "default"}>
              {PARTY_TYPE_LABELS[t] ?? t}
            </Tag>
          ))}
        </div>
      ),
    },
    {
      key: "phone",
      header: "Phone",
      render: (p) => <span>{p.phone ?? "—"}</span>,
    },
    {
      key: "broker",
      header: "Primary Broker",
      render: (p) => (
        <span>
          {p.primary_broker_id
            ? brokerNameById[p.primary_broker_id] ?? "Broker"
            : p.commission_bps !== null
              ? formatCommissionFromBps(p.commission_bps)
              : "Direct"}
        </span>
      ),
    },
    {
      key: "credit_limit",
      header: "Credit Limit",
      align: "right",
      render: (p) => (
        <span className="font-serif text-[18px] leading-none">
          {formatINRFromPaise(p.credit_limit_paise)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (p) => (
        <div className="flex items-center justify-end gap-2">
          <Link
            href={`/parties/${p.id}`}
            onClick={(e) => e.stopPropagation()}
            className="micro-label text-cobalt hover:underline"
          >
            Profile
          </Link>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setEditing(p);
            }}
            className="micro-label text-ink hover:text-cobalt hover:underline"
          >
            Edit
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="min-h-screen bg-paper text-ink">
      <TopBar
        backHref="/"
        backLabel="← Home"
        wordmark="Ughrani"
        rightLabel="Directory · Parties"
      />

      <main className="mx-auto max-w-6xl space-y-5 px-3 py-5 sm:px-4 md:space-y-8 md:px-8 md:py-12">
        <div className="flex flex-col justify-between gap-3 border-b border-rule pb-4 sm:flex-row sm:items-end sm:gap-4 sm:pb-6">
          <div>
            <p className="micro-label mb-2 text-muted">
              {t("parties.eyebrow")}
            </p>
            <h1 className="title-mask">
              <span className="page-title title-reveal">{t("parties.title")}</span>
            </h1>
          </div>
          <Button variant="primary" onClick={() => setAddOpen(true)}>
            {t("parties.add")}
          </Button>
        </div>

        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div className="w-full md:max-w-sm">
            <Field
              label="Search"
              placeholder="Firm name, contact, phone, or city"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Tabs
            ariaLabel="Filter parties by type"
            value={typeFilter}
            onChange={setTypeFilter}
            items={[
              { id: "all", label: "All" },
              { id: "buyer", label: "Buyers" },
              { id: "broker", label: "Brokers" },
              { id: "job_worker", label: "Mills" },
            ]}
          />
        </div>

        {error ? (
          <EmptyState
            title="Unable to load parties"
            description={error}
            action={
              <Button variant="outline" onClick={loadParties}>
                Retry
              </Button>
            }
          />
        ) : loading ? (
          <div className="border border-rule bg-sheet px-5 py-10 text-center text-[14px] text-muted">
            Loading parties...
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={parties}
            rowKey={(p) => p.id}
            renderMobileRow={(p) => (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <Link
                    href={`/parties/${p.id}`}
                    className="min-w-0 truncate font-serif text-[16px] leading-tight text-ink hover:text-cobalt"
                  >
                    {p.name}
                  </Link>
                  <div className="flex shrink-0 gap-1">
                    {p.party_types.map((t) => (
                      <Tag key={t} tone={t === "broker" ? "cobalt" : "default"}>
                        {t === "job_worker" ? "Mill" : PARTY_TYPE_LABELS[t] ?? t}
                      </Tag>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11.5px] text-muted">
                  <p className="min-w-0 truncate">
                    {[
                      p.city,
                      p.phone,
                      p.credit_limit_paise
                        ? `Limit ${formatINRFromPaise(p.credit_limit_paise)}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "—"}
                  </p>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <Link
                      href={`/parties/${p.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="micro-label text-cobalt hover:underline"
                    >
                      Profile
                    </Link>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditing(p);
                      }}
                      className="micro-label text-ink hover:text-cobalt hover:underline"
                    >
                      Edit
                    </button>
                  </div>
                </div>
              </div>
            )}
            empty={
              <EmptyState
                title="No matching parties"
                description={
                  search || typeFilter !== "all"
                    ? "Try clearing your search or switching the type filter."
                    : "Add your first buyer, broker (dalal), or job-work mill to get started."
                }
                action={
                  <Button variant="primary" onClick={() => setAddOpen(true)}>
                    + Quick Add Party
                  </Button>
                }
              />
            }
          />
        )}
      </main>

      <Drawer
        open={addOpen}
        onClose={() => setAddOpen(false)}
        subtitle="Quick Add"
        title="New Party"
      >
        {addOpen ? (
          <PartyForm
            mode="create"
            brokers={allBrokers}
            submitting={submitting}
            onSubmit={handleCreate}
            onCancel={() => setAddOpen(false)}
          />
        ) : null}
      </Drawer>

      <Drawer
        open={editing !== null}
        onClose={() => setEditing(null)}
        subtitle="Edit Details"
        title={editing?.name ?? ""}
      >
        {editing ? (
          <PartyForm
            mode="edit"
            initial={editing}
            brokers={allBrokers}
            submitting={submitting}
            onSubmit={handleUpdate}
            onCancel={() => setEditing(null)}
          />
        ) : null}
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
