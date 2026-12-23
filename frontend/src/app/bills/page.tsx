"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { AttachmentPanel } from "@/components/AttachmentPanel";
import {
  Button,
  DataTable,
  Drawer,
  EmptyState,
  Field,
  Select,
  Tabs,
  Tag,
  Toast,
  TopBar,
  type Column,
} from "@/components/ui";
import { QuickAddBillDrawer } from "@/components/bills/QuickAddBillDrawer";
import {
  ApiError,
  getBillBuckets,
  getCurrentUser,
  listBillDisputes,
  listBills,
  listParties,
  raiseDispute,
  resolveDispute,
  updateBill,
  voidBill,
  type Bill,
  type BillBuckets,
  type CurrentUser,
  type Dispute,
  type DisputeReasonCode,
  type Party,
} from "@/lib/api";
import {
  formatDateDDMMMYYYY,
  formatINRFromPaise,
  parseRupeesToPaise,
  todayISTIso,
} from "@/lib/format";
import { useI18n } from "@/lib/i18n";

const DISPUTE_REASONS: { value: DisputeReasonCode; label: string }[] = [
  { value: "shade_variation", label: "Shade variation" },
  { value: "meter_shortage", label: "Meter shortage" },
  { value: "late_delivery", label: "Late delivery" },
  { value: "damage", label: "Damage" },
  { value: "other", label: "Other" },
];

const FILTER_TABS = [
  { id: "all", label: "All" },
  { id: "not_due", label: "Not Due" },
  { id: "overdue", label: "Overdue" },
  { id: "60_plus", label: "60+ Days" },
  { id: "90_plus", label: "90+ Days" },
  { id: "disputed", label: "Disputed" },
  { id: "paid", label: "Paid" },
];

function billStatusTone(bill: Bill): "default" | "cobalt" | "alert" | "muted" {
  if (bill.is_voided) return "muted";
  if (bill.status === "overdue" || bill.has_open_dispute) return "alert";
  if (bill.status === "part_paid" || bill.status === "paid") return "cobalt";
  return "default";
}

function billStatusLabel(bill: Bill): string {
  if (bill.is_voided) return "Voided";
  if (bill.has_open_dispute) return "Disputed";
  return bill.status.replace("_", " ");
}

export default function BillsPage() {
  const { t } = useI18n();
  const [bills, setBills] = useState<Bill[]>([]);
  const [buyers, setBuyers] = useState<Party[]>([]);
  const [partiesById, setPartiesById] = useState<Record<string, Party>>({});
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);

  const [filter, setFilter] = useState("all");
  const [fy, setFy] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [selectedBill, setSelectedBill] = useState<Bill | null>(null);
  const [buckets, setBuckets] = useState<BillBuckets | null>(null);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [disputeAmount, setDisputeAmount] = useState("");
  const [disputeReason, setDisputeReason] = useState<DisputeReasonCode>("shade_variation");
  const [disputeNote, setDisputeNote] = useState("");
  const [disputeDate, setDisputeDate] = useState(todayISTIso());
  const [resolveAmounts, setResolveAmounts] = useState<Record<string, string>>({});
  const [disputeBusy, setDisputeBusy] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [voiding, setVoiding] = useState(false);
  const [editingBill, setEditingBill] = useState(false);
  const [editCreditDays, setEditCreditDays] = useState("");
  const [editTransport, setEditTransport] = useState("");
  const [editLr, setEditLr] = useState("");
  const [editBales, setEditBales] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [toast, setToast] = useState<{
    open: boolean;
    message: string;
    tone: "cobalt" | "alert";
  }>({ open: false, message: "", tone: "cobalt" });

  const loadBills = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listBills({ status: filter, search, fy });
      setBills(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Please sign in to view your bills.");
      } else {
        setError(err instanceof Error ? err.message : "Could not load bills.");
      }
    } finally {
      setLoading(false);
    }
  }, [filter, search, fy]);

  useEffect(() => {
    const timer = window.setTimeout(() => loadBills(), 150);
    return () => window.clearTimeout(timer);
  }, [loadBills]);

  useEffect(() => {
    async function loadMeta() {
      try {
        const [user, allParties] = await Promise.all([
          getCurrentUser(),
          listParties(),
        ]);
        setCurrentUser(user);
        setBuyers(allParties.filter((p) => p.party_types.includes("buyer")));
        const map: Record<string, Party> = {};
        for (const p of allParties) map[p.id] = p;
        setPartiesById(map);
      } catch {
        // handled in main loader
      }
    }
    loadMeta();
  }, []);

  const columns: Column<Bill>[] = useMemo(
    () => [
      {
        key: "bill_number",
        header: "Bill",
        render: (b) => (
          <div>
            <p className="font-medium text-ink">{b.bill_number}</p>
            <p className="text-[12px] text-muted">
              {formatDateDDMMMYYYY(b.bill_date)}
            </p>
          </div>
        ),
      },
      {
        key: "buyer",
        header: "Buyer",
        render: (b) => (
          <div>
            <p className="font-serif text-[18px] leading-tight text-ink">
              {partiesById[b.buyer_id]?.name ?? "Buyer"}
            </p>
            <p className="text-[12px] text-muted">
              {b.broker_id ? partiesById[b.broker_id]?.name ?? "Broker" : "Direct"}
            </p>
          </div>
        ),
      },
      {
        key: "due_date",
        header: "Due Date",
        render: (b) => <span>{formatDateDDMMMYYYY(b.due_date)}</span>,
      },
      {
        key: "lr",
        header: "LR / Bales",
        render: (b) => (
          <span className="text-[13px] text-muted">
            {b.lr_number ?? "—"}
            {b.bale_count !== null ? ` · ${b.bale_count}b` : ""}
          </span>
        ),
      },
      {
        key: "status",
        header: "Status",
        render: (b) => <Tag tone={billStatusTone(b)}>{billStatusLabel(b)}</Tag>,
      },
      {
        key: "amount",
        header: "Amount",
        align: "right",
        render: (b) => (
          <span
            className={`font-serif text-[20px] leading-none ${
              b.status === "overdue" ? "text-alert" : "text-ink"
            }`}
          >
            {formatINRFromPaise(b.amount_paise)}
          </span>
        ),
      },
    ],
    [partiesById],
  );

  const loadBillDetail = useCallback(async (billId: string) => {
    try {
      const [b, d] = await Promise.all([
        getBillBuckets(billId),
        listBillDisputes(billId),
      ]);
      setBuckets(b);
      setDisputes(d);
    } catch {
      setBuckets(null);
      setDisputes([]);
    }
  }, []);

  useEffect(() => {
    if (selectedBill) {
      loadBillDetail(selectedBill.id);
    } else {
      setBuckets(null);
      setDisputes([]);
    }
  }, [selectedBill, loadBillDetail]);

  async function handleRaiseDispute(e: FormEvent) {
    e.preventDefault();
    if (!selectedBill) return;
    let amountPaise: number | null;
    try {
      amountPaise = parseRupeesToPaise(disputeAmount);
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Invalid dispute amount.",
        tone: "alert",
      });
      return;
    }
    if (!amountPaise || amountPaise <= 0) {
      setToast({ open: true, message: "Enter a dispute amount > 0.", tone: "alert" });
      return;
    }

    setDisputeBusy(true);
    try {
      await raiseDispute(selectedBill.id, {
        amount_paise: amountPaise,
        reason_code: disputeReason,
        note: disputeNote.trim() || null,
        raised_date: disputeDate,
      });
      setDisputeAmount("");
      setDisputeNote("");
      await Promise.all([loadBillDetail(selectedBill.id), loadBills()]);
      setToast({ open: true, message: "Dispute raised.", tone: "cobalt" });
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not raise dispute.",
        tone: "alert",
      });
    } finally {
      setDisputeBusy(false);
    }
  }

  async function handleResolve(dispute: Dispute, resolution: "settled" | "rejected") {
    if (!selectedBill) return;
    const raw = resolveAmounts[dispute.id] ?? "";
    let paise: number | null;
    try {
      paise = raw.trim()
        ? parseRupeesToPaise(raw)
        : dispute.remaining_disputed_paise;
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Invalid resolution amount.",
        tone: "alert",
      });
      return;
    }
    if (!paise || paise <= 0) return;

    setDisputeBusy(true);
    try {
      await resolveDispute(dispute.id, {
        resolution,
        amount_paise: paise,
      });
      setResolveAmounts((prev) => ({ ...prev, [dispute.id]: "" }));
      await Promise.all([loadBillDetail(selectedBill.id), loadBills()]);
      setToast({
        open: true,
        message:
          resolution === "settled"
            ? "Dispute settled (moved to Discounted)."
            : "Dispute rejected (returned to Collectible).",
        tone: "cobalt",
      });
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not resolve dispute.",
        tone: "alert",
      });
    } finally {
      setDisputeBusy(false);
    }
  }

  async function handleVoid(e: FormEvent) {
    e.preventDefault();
    if (!selectedBill || voidReason.trim().length < 3) return;
    setVoiding(true);
    try {
      const updated = await voidBill(selectedBill.id, voidReason.trim());
      setSelectedBill(updated);
      setVoidReason("");
      setToast({
        open: true,
        message: `Bill ${updated.bill_number} voided.`,
        tone: "cobalt",
      });
      await loadBills();
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not void bill.",
        tone: "alert",
      });
    } finally {
      setVoiding(false);
    }
  }

  return (
    <div className="min-h-screen bg-paper text-ink">
      <TopBar
        backHref="/"
        backLabel="← Home"
        wordmark="Ughrani"
        rightLabel="Ledger · Bills"
      />

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 md:px-8 md:py-12">
        <div className="flex flex-col justify-between gap-4 border-b border-rule pb-6 sm:flex-row sm:items-end">
          <div>
            <p className="micro-label mb-2 text-muted">
              {t("bills.eyebrow")}
            </p>
            <h1 className="title-mask">
              <span className="page-title title-reveal">{t("bills.title")}</span>
            </h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/import">
              <Button variant="outline">{t("bills.importCsv")}</Button>
            </Link>
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              {t("bills.add")}
            </Button>
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full md:max-w-sm">
              <Field
                label="Search"
                placeholder="Bill number, LR number, or transport"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="w-full sm:w-48">
              <Select
                label="Financial Year"
                value={fy}
                onChange={(e) => setFy(e.target.value)}
                options={[
                  { value: "all", label: "All Years" },
                  { value: "2026-27", label: "FY 2026–27" },
                  { value: "2025-26", label: "FY 2025–26" },
                  { value: "2024-25", label: "FY 2024–25" },
                ]}
              />
            </div>
          </div>
          <Tabs
            ariaLabel="Filter bills"
            value={filter}
            onChange={setFilter}
            items={FILTER_TABS}
          />
        </div>

        {error ? (
          <EmptyState
            title="Unable to load bills"
            description={error}
            action={
              <Button variant="outline" onClick={loadBills}>
                Retry
              </Button>
            }
          />
        ) : loading ? (
          <div className="border border-rule bg-sheet px-5 py-10 text-center text-[14px] text-muted">
            Loading bills...
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={bills}
            rowKey={(b) => b.id}
            onRowClick={(b) => {
              setSelectedBill(b);
              setVoidReason("");
            }}
            renderMobileRow={(b) => (
              <div className="space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate font-serif text-[16px] leading-tight text-ink">
                    {partiesById[b.buyer_id]?.name ?? "Buyer"}
                  </span>
                  <span className="shrink-0 font-serif text-[17px] leading-none tabular-nums text-ink">
                    {formatINRFromPaise(b.amount_paise)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11.5px] text-muted">
                  <span className="min-w-0 truncate">
                    {b.bill_number} · Due {formatDateDDMMMYYYY(b.due_date)}
                    {b.lr_number ? ` · ${b.lr_number}` : ""}
                  </span>
                  <Tag
                    tone={
                      b.status === "overdue"
                        ? "alert"
                        : b.status === "paid"
                          ? "cobalt"
                          : "default"
                    }
                  >
                    {b.status.replace("_", " ")}
                  </Tag>
                </div>
              </div>
            )}
            empty={
              <EmptyState
                title="No bills match this filter"
                description="Try switching the filter tab or add a new bill."
                action={
                  <Button variant="primary" onClick={() => setAddOpen(true)}>
                    + Quick Add Bill
                  </Button>
                }
              />
            }
          />
        )}
      </main>

      <QuickAddBillDrawer
        open={addOpen}
        onClose={() => setAddOpen(false)}
        buyers={buyers}
        currentUser={currentUser}
        onCreated={async (bill, keepOpen) => {
          setToast({
            open: true,
            message: keepOpen
              ? `Saved ${bill.bill_number}. Ready for next.`
              : `Bill ${bill.bill_number} saved.`,
            tone: "cobalt",
          });
          await loadBills();
        }}
      />

      {/* Bill Detail & LR Drawer */}
      <Drawer
        open={selectedBill !== null}
        onClose={() => setSelectedBill(null)}
        subtitle={
          selectedBill
            ? `Bill ${selectedBill.bill_number} · ${formatDateDDMMMYYYY(selectedBill.bill_date)}`
            : undefined
        }
        title={
          selectedBill
            ? partiesById[selectedBill.buyer_id]?.name ?? "Bill Details"
            : ""
        }
      >
        {selectedBill ? (
          <div className="space-y-6">
            <div className="flex items-center justify-between border-b border-rule pb-4">
              <div>
                <p className="micro-label text-muted">Amount</p>
                <p
                  className={`mt-1 font-serif text-[36px] leading-none tabular-nums ${
                    selectedBill.status === "overdue" ? "text-alert" : "text-ink"
                  }`}
                >
                  {formatINRFromPaise(selectedBill.amount_paise)}
                </p>
              </div>
              <Tag tone={billStatusTone(selectedBill)}>
                {billStatusLabel(selectedBill)}
              </Tag>
            </div>

            <dl className="divide-y divide-rule border border-rule bg-paper text-[14px]">
              <div className="flex justify-between px-4 py-3">
                <dt className="micro-label text-muted">Due Date</dt>
                <dd className="tabular-nums">
                  {formatDateDDMMMYYYY(selectedBill.due_date)} ({selectedBill.credit_days}d)
                </dd>
              </div>
              <div className="flex justify-between px-4 py-3">
                <dt className="micro-label text-muted">Broker</dt>
                <dd>
                  {selectedBill.broker_id
                    ? partiesById[selectedBill.broker_id]?.name ?? "Broker"
                    : "Direct"}
                </dd>
              </div>
              <div className="flex justify-between px-4 py-3">
                <dt className="micro-label text-muted">Transport</dt>
                <dd>{selectedBill.transport_name ?? "—"}</dd>
              </div>
              <div className="flex justify-between px-4 py-3">
                <dt className="micro-label text-muted">LR Number</dt>
                <dd className="tabular-nums">{selectedBill.lr_number ?? "—"}</dd>
              </div>
              <div className="flex justify-between px-4 py-3">
                <dt className="micro-label text-muted">Bales</dt>
                <dd className="tabular-nums">
                  {selectedBill.bale_count ?? "—"}
                </dd>
              </div>
              {selectedBill.notes ? (
                <div className="flex justify-between gap-4 px-4 py-3">
                  <dt className="micro-label text-muted">Notes</dt>
                  <dd className="text-right">{selectedBill.notes}</dd>
                </div>
              ) : null}
            </dl>

            {!selectedBill.is_voided ? (
              <div className="space-y-3 border border-rule bg-paper p-4">
                <div className="flex items-center justify-between">
                  <p className="micro-label text-ink">{t("bills.edit")}</p>
                  <button
                    type="button"
                    onClick={() => {
                      if (!editingBill) {
                        setEditCreditDays(String(selectedBill.credit_days));
                        setEditTransport(selectedBill.transport_name ?? "");
                        setEditLr(selectedBill.lr_number ?? "");
                        setEditBales(
                          selectedBill.bale_count !== null &&
                            selectedBill.bale_count !== undefined
                            ? String(selectedBill.bale_count)
                            : "",
                        );
                        setEditNotes(selectedBill.notes ?? "");
                      }
                      setEditingBill((v) => !v);
                    }}
                    className="micro-label text-cobalt hover:underline"
                  >
                    {editingBill ? "Cancel" : "Edit"}
                  </button>
                </div>
                {editingBill ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setSavingEdit(true);
                      try {
                        const updated = await updateBill(selectedBill.id, {
                          credit_days: Number(editCreditDays) || selectedBill.credit_days,
                          transport_name: editTransport.trim() || null,
                          lr_number: editLr.trim() || null,
                          bale_count: editBales.trim() ? Number(editBales) : null,
                          notes: editNotes.trim() || null,
                        });
                        setSelectedBill(updated);
                        setEditingBill(false);
                        await loadBills();
                        setToast({
                          open: true,
                          message: "Bill details updated.",
                          tone: "cobalt",
                        });
                      } catch (err) {
                        setToast({
                          open: true,
                          message:
                            err instanceof Error ? err.message : "Could not update bill.",
                          tone: "alert",
                        });
                      } finally {
                        setSavingEdit(false);
                      }
                    }}
                    className="space-y-3"
                  >
                    <div className="grid grid-cols-2 gap-3">
                      <Field
                        label="Credit Days"
                        type="number"
                        min={0}
                        max={365}
                        value={editCreditDays}
                        onChange={(e) => setEditCreditDays(e.target.value)}
                      />
                      <Field
                        label="Bales"
                        type="number"
                        min={0}
                        value={editBales}
                        onChange={(e) => setEditBales(e.target.value)}
                      />
                      <Field
                        label="Transport"
                        value={editTransport}
                        onChange={(e) => setEditTransport(e.target.value)}
                        placeholder="e.g. VRL Logistics"
                      />
                      <Field
                        label="LR Number"
                        value={editLr}
                        onChange={(e) => setEditLr(e.target.value)}
                        placeholder="e.g. LR-8842"
                      />
                    </div>
                    <Field
                      label="Notes"
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      placeholder="Optional dispatch note"
                    />
                    <Button type="submit" variant="primary" fullWidth disabled={savingEdit}>
                      {savingEdit ? "Saving..." : t("bills.saveChanges")}
                    </Button>
                  </form>
                ) : null}
              </div>
            ) : null}

            {/* 4-Bucket Breakdown */}
            {buckets && !selectedBill.is_voided ? (
              <div className="space-y-2">
                <p className="micro-label text-muted">Bill Money Split</p>
                <div className="grid grid-cols-2 border border-rule bg-paper tabular-nums">
                  <div className="border-b border-r border-rule px-3.5 py-3">
                    <p className="micro-label text-muted">Paid</p>
                    <p className="mt-1 font-serif text-[20px] leading-none text-cobalt">
                      {formatINRFromPaise(buckets.paid_paise)}
                    </p>
                  </div>
                  <div className="border-b border-rule px-3.5 py-3">
                    <p className="micro-label text-muted">Collectible</p>
                    <p className="mt-1 font-serif text-[20px] leading-none text-ink">
                      {formatINRFromPaise(buckets.collectible_paise)}
                    </p>
                  </div>
                  <div className="border-r border-rule px-3.5 py-3">
                    <p className="micro-label text-muted">Disputed</p>
                    <p
                      className={`mt-1 font-serif text-[20px] leading-none ${
                        buckets.disputed_paise > 0 ? "text-alert" : "text-ink"
                      }`}
                    >
                      {formatINRFromPaise(buckets.disputed_paise)}
                    </p>
                  </div>
                  <div className="px-3.5 py-3">
                    <p className="micro-label text-muted">Discounted</p>
                    <p className="mt-1 font-serif text-[20px] leading-none text-ink">
                      {formatINRFromPaise(buckets.discounted_paise)}
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Disputes List & Actions */}
            {!selectedBill.is_voided ? (
              <div className="space-y-3 border-t border-rule pt-5">
                <p className="micro-label text-muted">Disputes</p>

                {disputes.length > 0 ? (
                  <div className="space-y-2.5">
                    {disputes.map((d) => (
                      <div
                        key={d.id}
                        className="space-y-2 border border-rule bg-paper p-3 text-[13px]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-medium text-ink">
                              {d.reason_code.replace("_", " ")} ·{" "}
                              <span className="tabular-nums">
                                {formatINRFromPaise(d.disputed_amount_paise)}
                              </span>
                            </p>
                            <p className="text-[12px] text-muted">
                              {formatDateDDMMMYYYY(d.raised_date)} · {d.note}
                            </p>
                          </div>
                          <Tag tone={d.status === "open" ? "alert" : "muted"}>
                            {d.is_voided ? "Voided" : d.status}
                          </Tag>
                        </div>

                        {d.status === "open" && !d.is_voided ? (
                          <div className="flex flex-wrap items-center gap-2 border-t border-rule/50 pt-2">
                            <input
                              type="text"
                              inputMode="decimal"
                              placeholder={`Full (${Math.trunc(d.remaining_disputed_paise / 100)})`}
                              value={resolveAmounts[d.id] ?? ""}
                              onChange={(e) =>
                                setResolveAmounts((prev) => ({
                                  ...prev,
                                  [d.id]: e.target.value,
                                }))
                              }
                              className="h-[36px] w-32 rounded-[2px] border border-rule bg-sheet px-2.5 text-[14px] tabular-nums focus:border-cobalt focus:outline-none"
                            />
                            <Button
                              variant="primary"
                              disabled={disputeBusy}
                              onClick={() => handleResolve(d, "settled")}
                              className="h-[36px] px-3 text-[12px]"
                            >
                              Settle (Discount)
                            </Button>
                            <Button
                              variant="outline"
                              disabled={disputeBusy}
                              onClick={() => handleResolve(d, "rejected")}
                              className="h-[36px] px-3 text-[12px]"
                            >
                              Reject
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}

                {buckets && buckets.collectible_paise > 0 ? (
                  <form
                    onSubmit={handleRaiseDispute}
                    className="space-y-3 border border-rule bg-paper p-3.5"
                  >
                    <p className="micro-label text-ink">Raise Dispute</p>
                    <div className="grid grid-cols-2 gap-3">
                      <Field
                        label="Amount (₹)"
                        inputMode="decimal"
                        required
                        value={disputeAmount}
                        onChange={(e) => setDisputeAmount(e.target.value)}
                        placeholder={`Max ${Math.trunc(buckets.collectible_paise / 100)}`}
                      />
                      <Field
                        label="Date"
                        type="date"
                        required
                        value={disputeDate}
                        onChange={(e) => setDisputeDate(e.target.value)}
                      />
                    </div>
                    <Select
                      label="Reason"
                      value={disputeReason}
                      onChange={(e) =>
                        setDisputeReason(e.target.value as DisputeReasonCode)
                      }
                      options={DISPUTE_REASONS}
                    />
                    <Field
                      label="Note"
                      value={disputeNote}
                      onChange={(e) => setDisputeNote(e.target.value)}
                      placeholder="Short details for buyer/dalal"
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      fullWidth
                      disabled={disputeBusy}
                    >
                      {disputeBusy ? "Saving..." : "Raise Dispute"}
                    </Button>
                  </form>
                ) : null}
              </div>
            ) : null}

            {selectedBill.is_voided ? (
              <div className="border border-rule bg-paper px-4 py-3 text-[13px] text-muted">
                <p className="micro-label">Voided Reason</p>
                <p className="mt-1 text-ink">
                  {selectedBill.voided_reason ?? "—"}
                </p>
              </div>
            ) : currentUser?.role === "owner" ? (
              <form
                onSubmit={handleVoid}
                className="space-y-3 border-t border-rule pt-5"
              >
                <p className="micro-label text-muted">Void Bill (Owner Only)</p>
                <Field
                  label="Reason"
                  required
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="e.g. Entered wrong bill number"
                />
                <Button type="submit" variant="outline" fullWidth disabled={voiding}>
                  {voiding ? "Voiding..." : "Void Bill"}
                </Button>
              </form>
            ) : null}

            <AttachmentPanel
              entityType="bill"
              entityId={selectedBill.id}
              defaultCategory="lr_bilty"
              isOwner={currentUser?.role === "owner"}
              onNotify={(message, tone) =>
                setToast({
                  open: true,
                  message,
                  tone: tone === "alert" ? "alert" : "cobalt",
                })
              }
            />
          </div>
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
