"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Button,
  DataTable,
  Drawer,
  EmptyState,
  Field,
  Select,
  Tag,
  Toast,
  TopBar,
  type Column,
} from "@/components/ui";
import {
  ApiError,
  applyPaymentAdvance,
  createPayment,
  getCurrentUser,
  listParties,
  listPayments,
  previewPaymentAllocation,
  voidPayment,
  type AllocationPreviewItem,
  type CurrentUser,
  type Party,
  type Payment,
  type PaymentMode,
} from "@/lib/api";
import {
  formatDateDDMMMYYYY,
  formatINRFromPaise,
  formatRupeesInputFromPaise,
  parseRupeesToPaise,
  todayISTIso,
} from "@/lib/format";
import { useI18n } from "@/lib/i18n";

const MODE_LABELS: Record<string, string> = {
  rtgs_neft: "RTGS / NEFT",
  upi: "UPI",
  cash: "Cash",
  angadia: "Angadia",
};

export default function PaymentsPage() {
  const { t } = useI18n();
  const [payments, setPayments] = useState<Payment[]>([]);
  const [buyers, setBuyers] = useState<Party[]>([]);
  const [partiesById, setPartiesById] = useState<Record<string, Party>>({});
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Receive drawer state
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [buyerId, setBuyerId] = useState("");
  const [amount, setAmount] = useState("");
  const [katauti, setKatauti] = useState("");
  const [paymentDate, setPaymentDate] = useState(todayISTIso());
  const [mode, setMode] = useState<PaymentMode>("rtgs_neft");
  const [reference, setReference] = useState("");
  const [previewItems, setPreviewItems] = useState<AllocationPreviewItem[]>([]);
  const [manualSplits, setManualSplits] = useState<Record<string, string>>({});
  const [isManualEdited, setIsManualEdited] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Detail, apply-advance & void drawer
  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);
  const [advanceCandidates, setAdvanceCandidates] = useState<AllocationPreviewItem[]>([]);
  const [advanceInputs, setAdvanceInputs] = useState<Record<string, string>>({});
  const [applyingAdvance, setApplyingAdvance] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [voiding, setVoiding] = useState(false);

  const [toast, setToast] = useState<{
    open: boolean;
    message: string;
    tone: "cobalt" | "alert";
  }>({ open: false, message: "", tone: "cobalt" });

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listPayments();
      setPayments(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Please sign in to view payments.");
      } else {
        setError(err instanceof Error ? err.message : "Could not load payments.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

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
        // handled by loadPayments
      }
    }
    loadMeta();
  }, []);

  // Fetch auto-allocation preview from backend whenever buyer or amount changes
  useEffect(() => {
    if (!receiveOpen || !buyerId) {
      setPreviewItems([]);
      setManualSplits({});
      return;
    }

    let paise: number | null = null;
    let katPaise = 0;
    try {
      paise = parseRupeesToPaise(amount);
      katPaise = parseRupeesToPaise(katauti) ?? 0;
    } catch {
      setPreviewItems([]);
      return;
    }
    if (!paise || paise <= 0) {
      setPreviewItems([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const res = await previewPaymentAllocation(buyerId, paise!, katPaise);
        setPreviewItems(res.allocations);
        const defaults: Record<string, string> = {};
        for (const item of res.allocations) {
          defaults[item.bill_id] =
            item.allocated_paise > 0
              ? formatRupeesInputFromPaise(item.allocated_paise)
              : "";
        }
        setManualSplits(defaults);
        setIsManualEdited(false);
      } catch {
        setPreviewItems([]);
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [receiveOpen, buyerId, amount, katauti]);

  // Load open bills for Apply Unallocated Advance when opening payment detail drawer
  useEffect(() => {
    if (!selectedPayment || selectedPayment.is_voided || selectedPayment.unallocated_advance_paise <= 0) {
      setAdvanceCandidates([]);
      setAdvanceInputs({});
      return;
    }
    let active = true;
    previewPaymentAllocation(selectedPayment.buyer_id, selectedPayment.unallocated_advance_paise)
      .then((res) => {
        if (!active) return;
        setAdvanceCandidates(res.allocations);
        const defaults: Record<string, string> = {};
        for (const item of res.allocations) {
          defaults[item.bill_id] =
            item.allocated_paise > 0 ? formatRupeesInputFromPaise(item.allocated_paise) : "";
        }
        setAdvanceInputs(defaults);
      })
      .catch(() => {
        if (active) setAdvanceCandidates([]);
      });
    return () => {
      active = false;
    };
  }, [selectedPayment]);

  const splitTotals = useMemo(() => {
    let paymentPaise = 0;
    try {
      paymentPaise = parseRupeesToPaise(amount) ?? 0;
    } catch {
      paymentPaise = 0;
    }
    let allocatedPaise = 0;
    for (const item of previewItems) {
      const raw = manualSplits[item.bill_id] ?? "";
      try {
        allocatedPaise += parseRupeesToPaise(raw) ?? 0;
      } catch {
        // invalid entry caught on submit
      }
    }
    return {
      paymentPaise,
      allocatedPaise,
      advancePaise: paymentPaise - allocatedPaise,
    };
  }, [amount, previewItems, manualSplits]);

  async function handleReceiveSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!buyerId) {
      setFormError("Select a buyer.");
      return;
    }

    let paymentPaise: number | null;
    let katautiPaise = 0;
    try {
      paymentPaise = parseRupeesToPaise(amount);
      katautiPaise = parseRupeesToPaise(katauti) ?? 0;
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Invalid amount.");
      return;
    }
    if (!paymentPaise || paymentPaise <= 0) {
      setFormError("Amount must be greater than zero.");
      return;
    }

    let allocationsPayload: { bill_id: string; amount_paise: number; katauti_paise?: number }[] | null = null;
    if (isManualEdited && previewItems.length > 0) {
      const built: { bill_id: string; amount_paise: number }[] = [];
      let sum = 0;
      for (const item of previewItems) {
        const raw = manualSplits[item.bill_id] ?? "";
        let val = 0;
        try {
          val = parseRupeesToPaise(raw) ?? 0;
        } catch {
          setFormError(`Invalid amount for bill ${item.bill_number}.`);
          return;
        }
        if (val > item.balance_before_paise) {
          setFormError(
            `Allocation for ${item.bill_number} exceeds remaining balance (${formatINRFromPaise(item.balance_before_paise)}).`,
          );
          return;
        }
        if (val > 0) {
          built.push({ bill_id: item.bill_id, amount_paise: val });
          sum += val;
        }
      }
      if (sum > paymentPaise) {
        setFormError("Total allocations exceed the payment amount.");
        return;
      }
      allocationsPayload = built;
    }

    setSubmitting(true);
    try {
      const created = await createPayment({
        buyer_id: buyerId,
        payment_date: paymentDate,
        amount_paise: paymentPaise,
        katauti_paise: katautiPaise,
        mode,
        reference_number: reference.trim() || null,
        allocations: allocationsPayload,
      });
      setReceiveOpen(false);
      setAmount("");
      setKatauti("");
      setReference("");
      setPreviewItems([]);
      setManualSplits({});
      setIsManualEdited(false);
      setToast({
        open: true,
        message:
          created.unallocated_advance_paise > 0
            ? `Received ${formatINRFromPaise(created.amount_paise)} (${formatINRFromPaise(created.unallocated_advance_paise)} unallocated advance).`
            : `Received ${formatINRFromPaise(created.amount_paise)}.`,
        tone: "cobalt",
      });
      await loadPayments();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save payment.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApplyAdvance(e: FormEvent) {
    e.preventDefault();
    if (!selectedPayment) return;
    const allocs: { bill_id: string; amount_paise: number }[] = [];
    let total = 0;
    for (const item of advanceCandidates) {
      const raw = advanceInputs[item.bill_id] ?? "";
      let paise = 0;
      try {
        paise = parseRupeesToPaise(raw) ?? 0;
      } catch {
        setToast({
          open: true,
          message: `Invalid amount for ${item.bill_number}.`,
          tone: "alert",
        });
        return;
      }
      if (paise > 0) {
        allocs.push({ bill_id: item.bill_id, amount_paise: paise });
        total += paise;
      }
    }
    if (allocs.length === 0) {
      setToast({ open: true, message: "Enter an amount to allocate.", tone: "alert" });
      return;
    }
    if (total > selectedPayment.unallocated_advance_paise) {
      setToast({
        open: true,
        message: "Total exceeds unallocated advance.",
        tone: "alert",
      });
      return;
    }

    setApplyingAdvance(true);
    try {
      const updated = await applyPaymentAdvance(selectedPayment.id, allocs);
      setSelectedPayment(updated);
      setToast({
        open: true,
        message: `Applied ${formatINRFromPaise(total)} from advance.`,
        tone: "cobalt",
      });
      await loadPayments();
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not apply advance.",
        tone: "alert",
      });
    } finally {
      setApplyingAdvance(false);
    }
  }

  async function handleVoid(e: FormEvent) {
    e.preventDefault();
    if (!selectedPayment || voidReason.trim().length < 3) return;
    setVoiding(true);
    try {
      const updated = await voidPayment(selectedPayment.id, voidReason.trim());
      setSelectedPayment(updated);
      setVoidReason("");
      setToast({
        open: true,
        message: "Payment voided and bill balances restored.",
        tone: "cobalt",
      });
      await loadPayments();
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not void payment.",
        tone: "alert",
      });
    } finally {
      setVoiding(false);
    }
  }

  const columns: Column<Payment>[] = useMemo(
    () => [
      {
        key: "date",
        header: "Date",
        render: (p) => <span>{formatDateDDMMMYYYY(p.payment_date)}</span>,
      },
      {
        key: "buyer",
        header: "Buyer",
        render: (p) => (
          <div>
            <p className="font-serif text-[18px] leading-tight text-ink">
              {partiesById[p.buyer_id]?.name ?? "Buyer"}
            </p>
            <p className="text-[12px] text-muted">
              {MODE_LABELS[p.mode] ?? p.mode}
              {p.reference_number ? ` · ${p.reference_number}` : ""}
            </p>
          </div>
        ),
      },
      {
        key: "status",
        header: "Status",
        render: (p) =>
          p.is_voided ? (
            <Tag tone="muted">Voided</Tag>
          ) : p.unallocated_advance_paise > 0 ? (
            <Tag tone="cobalt">Advance</Tag>
          ) : (
            <Tag>Allocated</Tag>
          ),
      },
      {
        key: "advance",
        header: "Unallocated",
        align: "right",
        render: (p) => (
          <span className="text-muted">
            {p.unallocated_advance_paise > 0
              ? formatINRFromPaise(p.unallocated_advance_paise)
              : "—"}
          </span>
        ),
      },
      {
        key: "amount",
        header: "Receipt",
        align: "right",
        render: (p) => (
          <span className="font-serif text-[20px] leading-none text-ink">
            {formatINRFromPaise(p.amount_paise)}
          </span>
        ),
      },
    ],
    [partiesById],
  );

  return (
    <div className="min-h-screen bg-paper text-ink">
      <TopBar
        backHref="/"
        backLabel="← Home"
        wordmark="Ughrani"
        rightLabel="Collections · Payments"
      />

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 md:px-8 md:py-12">
        <div className="flex flex-col justify-between gap-4 border-b border-rule pb-6 sm:flex-row sm:items-end">
          <div>
            <p className="micro-label mb-2 text-muted">
              {t("payments.eyebrow")}
            </p>
            <h1 className="title-mask">
              <span className="page-title title-reveal">{t("payments.title")}</span>
            </h1>
          </div>
          <Button variant="primary" onClick={() => setReceiveOpen(true)}>
            {t("payments.add")}
          </Button>
        </div>

        {error ? (
          <EmptyState
            title="Unable to load payments"
            description={error}
            action={
              <Button variant="outline" onClick={loadPayments}>
                Retry
              </Button>
            }
          />
        ) : loading ? (
          <div className="border border-rule bg-sheet px-5 py-10 text-center text-[14px] text-muted">
            Loading payments...
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={payments}
            rowKey={(p) => p.id}
            onRowClick={(p) => {
              setSelectedPayment(p);
              setVoidReason("");
            }}
            renderMobileRow={(p) => (
              <div className="space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate font-serif text-[16px] leading-tight text-ink">
                    {partiesById[p.buyer_id]?.name ?? "Buyer"}
                  </span>
                  <span className="shrink-0 font-serif text-[17px] leading-none tabular-nums text-ink">
                    {formatINRFromPaise(p.amount_paise)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11.5px] text-muted">
                  <span className="min-w-0 truncate">
                    {formatDateDDMMMYYYY(p.payment_date)} · {MODE_LABELS[p.mode] ?? p.mode}
                    {p.unallocated_advance_paise > 0
                      ? ` · Adv ${formatINRFromPaise(p.unallocated_advance_paise)}`
                      : ""}
                  </span>
                  <Tag
                    tone={
                      p.is_voided
                        ? "muted"
                        : p.unallocated_advance_paise > 0
                          ? "alert"
                          : "default"
                    }
                  >
                    {p.is_voided
                      ? "Voided"
                      : p.unallocated_advance_paise > 0
                        ? "Advance"
                        : "Allocated"}
                  </Tag>
                </div>
              </div>
            )}
            empty={
              <EmptyState
                title="No payments recorded yet"
                description="Log a receipt via RTGS/NEFT, UPI, cash, or angadia to auto-allocate oldest bills first."
                action={
                  <Button variant="primary" onClick={() => setReceiveOpen(true)}>
                    + Receive Payment
                  </Button>
                }
              />
            }
          />
        )}
      </main>

      {/* Receive Payment Drawer */}
      <Drawer
        open={receiveOpen}
        onClose={() => setReceiveOpen(false)}
        subtitle="Auto-allocates oldest open bills first"
        title="Receive Payment"
      >
        <form onSubmit={handleReceiveSubmit} className="space-y-4">
          <Select
            label="Buyer"
            required
            placeholder="Select buyer"
            value={buyerId}
            onChange={(e) => setBuyerId(e.target.value)}
            options={buyers.map((b) => ({
              value: b.id,
              label: b.city ? `${b.name} (${b.city})` : b.name,
            }))}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="Amount Received (₹)"
              inputMode="decimal"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 50000"
            />
            <Field
              label="Katauti / Deduction (₹)"
              inputMode="decimal"
              value={katauti}
              onChange={(e) => setKatauti(e.target.value)}
              placeholder="e.g. 1500"
              hint="Counts as Discounted on bill"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="Date"
              type="date"
              required
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
            />
            <Select
              label="Mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as PaymentMode)}
              options={[
                { value: "rtgs_neft", label: "RTGS / NEFT" },
                { value: "upi", label: "UPI" },
                { value: "cash", label: "Cash" },
                { value: "angadia", label: "Angadia" },
              ]}
            />
          </div>

          <Field
            label="Reference (Optional)"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="UTR / UPI ref / slip"
          />

          {/* Allocation Split Editor */}
          {buyerId && splitTotals.paymentPaise > 0 ? (
            <div className="space-y-3 border border-rule bg-paper p-3.5">
              <div className="flex items-center justify-between">
                <p className="micro-label text-ink">Allocation Split</p>
                {isManualEdited ? (
                  <Tag tone="cobalt">Manual</Tag>
                ) : (
                  <Tag>Auto</Tag>
                )}
              </div>

              {previewItems.length === 0 ? (
                <p className="text-[13px] text-muted">
                  No open bills. Full amount will be saved as unallocated advance.
                </p>
              ) : (
                <div className="divide-y divide-rule border border-rule bg-sheet">
                  {previewItems.map((item) => (
                    <div
                      key={item.bill_id}
                      className="flex items-center justify-between gap-3 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-ink">
                          {item.bill_number}
                        </p>
                        <p className="text-[11px] text-muted tabular-nums">
                          {formatDateDDMMMYYYY(item.bill_date)} · Bal{" "}
                          {formatINRFromPaise(item.balance_before_paise)}
                        </p>
                      </div>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Allocate to ${item.bill_number}`}
                        value={manualSplits[item.bill_id] ?? ""}
                        onChange={(e) => {
                          setIsManualEdited(true);
                          setManualSplits((prev) => ({
                            ...prev,
                            [item.bill_id]: e.target.value,
                          }));
                        }}
                        placeholder="0"
                        className="h-[38px] w-28 rounded-[2px] border border-rule bg-paper px-2.5 text-right text-[16px] tabular-nums text-ink focus:border-cobalt focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-between text-[13px] tabular-nums">
                <span className="text-muted">Allocated</span>
                <span className="font-medium text-ink">
                  {formatINRFromPaise(splitTotals.allocatedPaise)}
                </span>
              </div>
              <div className="flex justify-between text-[13px] tabular-nums">
                <span className="text-muted">Unallocated Advance</span>
                <span
                  className={
                    splitTotals.advancePaise < 0
                      ? "font-medium text-alert"
                      : "font-medium text-cobalt"
                  }
                >
                  {formatINRFromPaise(splitTotals.advancePaise)}
                </span>
              </div>
            </div>
          ) : null}

          {formError ? <p className="text-[13px] text-alert">{formError}</p> : null}

          <div className="flex gap-3 pt-2">
            <Button type="submit" variant="primary" fullWidth disabled={submitting}>
              {submitting ? "Saving..." : "Save Payment"}
            </Button>
            <Button variant="outline" onClick={() => setReceiveOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Payment Detail & Void Drawer */}
      <Drawer
        open={selectedPayment !== null}
        onClose={() => setSelectedPayment(null)}
        subtitle={
          selectedPayment
            ? `${MODE_LABELS[selectedPayment.mode] ?? selectedPayment.mode} · ${formatDateDDMMMYYYY(selectedPayment.payment_date)}`
            : undefined
        }
        title={
          selectedPayment
            ? partiesById[selectedPayment.buyer_id]?.name ?? "Payment"
            : ""
        }
      >
        {selectedPayment ? (
          <div className="space-y-6">
            <div className="flex items-center justify-between border-b border-rule pb-4">
              <div>
                <p className="micro-label text-muted">Amount Received</p>
                <p className="mt-1 font-serif text-[36px] leading-none tabular-nums">
                  {formatINRFromPaise(selectedPayment.amount_paise)}
                </p>
              </div>
              {selectedPayment.is_voided ? (
                <Tag tone="muted">Voided</Tag>
              ) : selectedPayment.unallocated_advance_paise > 0 ? (
                <Tag tone="cobalt">Advance</Tag>
              ) : (
                <Tag>Allocated</Tag>
              )}
            </div>

            <div className="space-y-2">
              <p className="micro-label text-muted">Bill Allocations</p>
              {selectedPayment.katauti_paise > 0 ? (
                <p className="text-[13px] text-muted tabular-nums">
                  Katauti deduction:{" "}
                  <span className="font-medium text-ink">
                    {formatINRFromPaise(selectedPayment.katauti_paise)}
                  </span>
                </p>
              ) : null}
              {selectedPayment.allocations.length === 0 ? (
                <p className="text-[13px] text-muted">
                  No allocations (held as advance).
                </p>
              ) : (
                <ul className="divide-y divide-rule overflow-hidden rounded-[10px] border border-rule bg-paper text-[14px]">
                  {selectedPayment.allocations.map((a) => (
                    <li
                      key={a.id}
                      className="flex items-center justify-between px-4 py-2.5 tabular-nums"
                    >
                      <span>{a.bill_number}</span>
                      <span>
                        {formatINRFromPaise(a.amount_paise)}
                        {a.katauti_paise > 0
                          ? ` (+${formatINRFromPaise(a.katauti_paise)} katauti)`
                          : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Apply Unallocated Advance */}
            {!selectedPayment.is_voided && selectedPayment.unallocated_advance_paise > 0 ? (
              <form
                onSubmit={handleApplyAdvance}
                className="space-y-3 rounded-[12px] border border-cobalt/40 bg-paper p-4"
              >
                <div className="flex items-center justify-between">
                  <p className="micro-label text-cobalt">Apply Unallocated Advance</p>
                  <span className="text-[13px] font-medium tabular-nums text-cobalt">
                    {formatINRFromPaise(selectedPayment.unallocated_advance_paise)} left
                  </span>
                </div>
                {advanceCandidates.length === 0 ? (
                  <p className="text-[13px] text-muted">
                    No open bills for this buyer right now.
                  </p>
                ) : (
                  <>
                    <div className="divide-y divide-rule overflow-hidden rounded-[10px] border border-rule bg-sheet">
                      {advanceCandidates.map((item) => (
                        <div
                          key={item.bill_id}
                          className="flex items-center justify-between gap-3 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-ink">
                              {item.bill_number}
                            </p>
                            <p className="text-[11px] text-muted tabular-nums">
                              Bal {formatINRFromPaise(item.balance_before_paise)}
                            </p>
                          </div>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={advanceInputs[item.bill_id] ?? ""}
                            onChange={(e) =>
                              setAdvanceInputs((prev) => ({
                                ...prev,
                                [item.bill_id]: e.target.value,
                              }))
                            }
                            placeholder="0"
                            className="h-[36px] w-28 rounded-[8px] border border-rule bg-paper px-2.5 text-right text-[14px] tabular-nums text-ink focus:border-cobalt focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                    <Button
                      type="submit"
                      variant="primary"
                      fullWidth
                      disabled={applyingAdvance}
                    >
                      {applyingAdvance ? "Applying..." : "Apply Advance to Bills"}
                    </Button>
                  </>
                )}
              </form>
            ) : null}

            {selectedPayment.is_voided ? (
              <div className="border border-rule bg-paper px-4 py-3 text-[13px] text-muted">
                <p className="micro-label">Voided Reason</p>
                <p className="mt-1 text-ink">
                  {selectedPayment.voided_reason ?? "—"}
                </p>
              </div>
            ) : currentUser?.role === "owner" ? (
              <form
                onSubmit={handleVoid}
                className="space-y-3 border-t border-rule pt-5"
              >
                <p className="micro-label text-muted">
                  Void Payment (Owner Only)
                </p>
                <Field
                  label="Reason"
                  required
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="e.g. RTGS returned / duplicate entry"
                />
                <Button type="submit" variant="outline" fullWidth disabled={voiding}>
                  {voiding ? "Voiding..." : "Void Payment"}
                </Button>
              </form>
            ) : null}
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
