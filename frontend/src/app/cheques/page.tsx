"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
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
import {
  ApiError,
  createCheque,
  getCurrentUser,
  listBills,
  listCheques,
  listParties,
  logChequeFollowUp,
  transitionCheque,
  voidCheque,
  type Bill,
  type Cheque,
  type CurrentUser,
  type Party,
} from "@/lib/api";
import {
  formatDateDDMMMYYYY,
  formatINRFromPaise,
  parseRupeesToPaise,
  todayISTIso,
} from "@/lib/format";
import { useI18n } from "@/lib/i18n";

function chequeTagTone(c: Cheque): "default" | "cobalt" | "alert" | "muted" {
  if (c.status === "bounced") return "alert";
  if (c.status === "cancelled") return "muted";
  if (c.status === "cleared" || c.status === "deposited" || c.due_soon) return "cobalt";
  return "default";
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export default function ChequesPage() {
  const { t } = useI18n();
  const [cheques, setCheques] = useState<Cheque[]>([]);
  const [buyers, setBuyers] = useState<Party[]>([]);
  const [partiesById, setPartiesById] = useState<Record<string, Party>>({});
  const [openBills, setOpenBills] = useState<Bill[]>([]);
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState("week");

  // Month cursor for calendar
  const [monthCursor, setMonthCursor] = useState(() => {
    const today = todayISTIso();
    return { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 };
  });

  // Add cheque drawer
  const [addOpen, setAddOpen] = useState(false);
  const [buyerId, setBuyerId] = useState("");
  const [chequeNumber, setChequeNumber] = useState("");
  const [bankName, setBankName] = useState("");
  const [amount, setAmount] = useState("");
  const [chequeDate, setChequeDate] = useState(todayISTIso());
  const [linkedIds, setLinkedIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Detail drawer
  const [selected, setSelected] = useState<Cheque | null>(null);
  const [bounceReason, setBounceReason] = useState("");
  const [followUpOutcome, setFollowUpOutcome] = useState("");
  const [followUpChannel, setFollowUpChannel] = useState<"call" | "whatsapp" | "visit" | "broker">("call");
  const [busy, setBusy] = useState(false);

  const [toast, setToast] = useState<{
    open: boolean;
    message: string;
    tone: "cobalt" | "alert";
  }>({ open: false, message: "", tone: "cobalt" });

  const loadCheques = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listCheques();
      setCheques(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Please sign in to view cheques.");
      } else {
        setError(err instanceof Error ? err.message : "Could not load cheques.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCheques();
  }, [loadCheques]);

  useEffect(() => {
    async function loadMeta() {
      try {
        const [user, allParties, bills] = await Promise.all([
          getCurrentUser().catch(() => null),
          listParties(),
          listBills(),
        ]);
        setCurrentUser(user);
        setBuyers(allParties.filter((p) => p.party_types.includes("buyer")));
        const map: Record<string, Party> = {};
        for (const p of allParties) map[p.id] = p;
        setPartiesById(map);
        setOpenBills(bills.filter((b) => !b.is_voided && b.status !== "paid"));
      } catch {
        // handled by loadCheques
      }
    }
    loadMeta();
  }, []);

  const todayIso = todayISTIso();
  const weekEndIso = addDaysIso(todayIso, 7);

  const bouncedAlerts = useMemo(
    () => cheques.filter((c) => c.needs_follow_up),
    [cheques],
  );

  const weekCheques = useMemo(
    () =>
      cheques.filter(
        (c) =>
          c.needs_follow_up ||
          (c.cheque_date >= todayIso && c.cheque_date <= weekEndIso),
      ),
    [cheques, todayIso, weekEndIso],
  );

  const buyerBills = useMemo(
    () => openBills.filter((b) => b.buyer_id === buyerId),
    [openBills, buyerId],
  );

  const monthDays = useMemo(() => {
    const first = new Date(Date.UTC(monthCursor.year, monthCursor.month, 1));
    const startWeekday = first.getUTCDay();
    const daysInMonth = new Date(Date.UTC(monthCursor.year, monthCursor.month + 1, 0)).getUTCDate();
    const cells: { iso: string | null; day: number | null; items: Cheque[] }[] = [];
    for (let i = 0; i < startWeekday; i++) {
      cells.push({ iso: null, day: null, items: [] });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${monthCursor.year}-${String(monthCursor.month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({
        iso,
        day: d,
        items: cheques.filter((c) => c.cheque_date === iso),
      });
    }
    return cells;
  }, [monthCursor, cheques]);

  const monthLabel = new Date(Date.UTC(monthCursor.year, monthCursor.month, 1)).toLocaleDateString(
    "en-GB",
    { month: "long", year: "numeric", timeZone: "UTC" },
  );

  function toggleBill(billId: string) {
    setLinkedIds((prev) =>
      prev.includes(billId) ? prev.filter((id) => id !== billId) : [...prev, billId],
    );
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!buyerId) {
      setFormError("Select a buyer.");
      return;
    }
    let paise: number | null;
    try {
      paise = parseRupeesToPaise(amount);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Invalid amount.");
      return;
    }
    if (!paise || paise <= 0) {
      setFormError("Amount must be greater than zero.");
      return;
    }

    setSubmitting(true);
    try {
      await createCheque({
        buyer_id: buyerId,
        cheque_number: chequeNumber.trim(),
        bank_name: bankName.trim(),
        amount_paise: paise,
        cheque_date: chequeDate,
        linked_bill_ids: linkedIds,
      });
      setAddOpen(false);
      setChequeNumber("");
      setBankName("");
      setAmount("");
      setLinkedIds([]);
      setToast({ open: true, message: "Cheque recorded.", tone: "cobalt" });
      await loadCheques();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save cheque.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTransition(
    status: "deposited" | "cleared" | "bounced" | "cancelled",
    reason?: string,
  ) {
    if (!selected) return;
    setBusy(true);
    try {
      const updated = await transitionCheque(selected.id, status, reason);
      setSelected(updated);
      setBounceReason("");
      await loadCheques();
      setToast({
        open: true,
        message: `Cheque marked ${updated.status}.`,
        tone: updated.status === "bounced" ? "alert" : "cobalt",
      });
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not update cheque.",
        tone: "alert",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleFollowUp(e: FormEvent) {
    e.preventDefault();
    if (!selected || followUpOutcome.trim().length < 2) return;
    setBusy(true);
    try {
      const updated = await logChequeFollowUp(selected.id, {
        channel: followUpChannel,
        outcome: followUpOutcome.trim(),
      });
      setSelected(updated);
      setFollowUpOutcome("");
      await loadCheques();
      setToast({ open: true, message: "Follow-up logged. Alert cleared.", tone: "cobalt" });
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not log follow-up.",
        tone: "alert",
      });
    } finally {
      setBusy(false);
    }
  }

  const columns: Column<Cheque>[] = useMemo(
    () => [
      {
        key: "date",
        header: "Cheque Date",
        render: (c) => (
          <div>
            <p className="tabular-nums">{formatDateDDMMMYYYY(c.cheque_date)}</p>
            {c.due_soon ? (
              <p className="micro-label mt-0.5 text-cobalt">Due to deposit</p>
            ) : null}
          </div>
        ),
      },
      {
        key: "buyer",
        header: "Buyer & Bank",
        render: (c) => (
          <div>
            <p className="font-serif text-[18px] leading-tight text-ink">
              {partiesById[c.buyer_id]?.name ?? "Buyer"}
            </p>
            <p className="text-[12px] text-muted">
              #{c.cheque_number} · {c.bank_name}
            </p>
          </div>
        ),
      },
      {
        key: "status",
        header: "Status",
        render: (c) => (
          <div className="flex flex-wrap gap-1.5">
            <Tag tone={chequeTagTone(c)}>{c.status}</Tag>
            {c.needs_follow_up ? <Tag tone="alert">Follow-up Due</Tag> : null}
          </div>
        ),
      },
      {
        key: "amount",
        header: "Amount",
        align: "right",
        render: (c) => (
          <span
            className={`font-serif text-[20px] leading-none ${
              c.status === "bounced" ? "text-alert" : "text-ink"
            }`}
          >
            {formatINRFromPaise(c.amount_paise)}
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
        rightLabel="Collections · PDCs"
      />

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 md:px-8 md:py-12">
        <div className="flex flex-col justify-between gap-4 border-b border-rule pb-6 sm:flex-row sm:items-end">
          <div>
            <p className="micro-label mb-2 text-muted">
              {t("cheques.eyebrow")}
            </p>
            <h1 className="title-mask">
              <span className="page-title title-reveal">{t("cheques.title")}</span>
            </h1>
          </div>
          <Button variant="primary" onClick={() => setAddOpen(true)}>
            {t("cheques.add")}
          </Button>
        </div>

        {/* Persistent red alert for bounced cheques awaiting follow-up */}
        {bouncedAlerts.length > 0 ? (
          <div role="alert" className="border border-alert bg-sheet px-5 py-4">
            <p className="micro-label text-alert">
              Bounced Cheque Alert — {bouncedAlerts.length} awaiting follow-up
            </p>
            <ul className="mt-2 space-y-1.5 text-[14px]">
              {bouncedAlerts.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-medium text-ink">
                      {partiesById[c.buyer_id]?.name ?? "Buyer"}
                    </span>{" "}
                    · #{c.cheque_number} ({formatINRFromPaise(c.amount_paise)}) —{" "}
                    <span className="text-alert">{c.bounced_reason ?? "Bounced"}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelected(c)}
                    className="micro-label text-alert underline"
                  >
                    Log Follow-up
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <Tabs
          ariaLabel="Cheque views"
          value={view}
          onChange={setView}
          items={[
            { id: "week", label: "Week List", count: weekCheques.length },
            { id: "month", label: "Month Calendar" },
            { id: "all", label: "All Cheques", count: cheques.length },
          ]}
        />

        {error ? (
          <EmptyState title="Unable to load cheques" description={error} />
        ) : loading ? (
          <div className="border border-rule bg-sheet px-5 py-10 text-center text-[14px] text-muted">
            Loading cheques...
          </div>
        ) : view === "month" ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <Button
                variant="outline"
                onClick={() =>
                  setMonthCursor((m) =>
                    m.month === 0 ? { year: m.year - 1, month: 11 } : { year: m.year, month: m.month - 1 },
                  )
                }
              >
                ← Prev
              </Button>
              <h2 className="font-serif text-[26px] font-normal">{monthLabel}</h2>
              <Button
                variant="outline"
                onClick={() =>
                  setMonthCursor((m) =>
                    m.month === 11 ? { year: m.year + 1, month: 0 } : { year: m.year, month: m.month + 1 },
                  )
                }
              >
                Next →
              </Button>
            </div>

            <div className="grid grid-cols-7 border-l border-t border-rule bg-sheet">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                <div
                  key={d}
                  className="micro-label border-b border-r border-rule px-2 py-2 text-center text-muted"
                >
                  {d}
                </div>
              ))}
              {monthDays.map((cell, idx) => (
                <div
                  key={idx}
                  className="min-h-[96px] border-b border-r border-rule p-1.5"
                >
                  {cell.day !== null ? (
                    <>
                      <p
                        className={`text-[11px] tabular-nums ${
                          cell.iso === todayIso ? "font-semibold text-cobalt" : "text-muted"
                        }`}
                      >
                        {cell.day}
                      </p>
                      <div className="mt-1 space-y-1">
                        {cell.items.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setSelected(c)}
                            className={`block w-full truncate border px-1.5 py-0.5 text-left text-[11px] tabular-nums ${
                              c.needs_follow_up
                                ? "border-alert text-alert"
                                : c.due_soon
                                  ? "border-cobalt bg-cobalt/5 text-cobalt"
                                  : "border-rule text-ink"
                            }`}
                          >
                            {formatINRFromPaise(c.amount_paise)}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={view === "week" ? weekCheques : cheques}
            rowKey={(c) => c.id}
            onRowClick={(c) => {
              setSelected(c);
              setBounceReason("");
              setFollowUpOutcome("");
            }}
            renderMobileRow={(c) => (
              <div className="space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate font-serif text-[16px] leading-tight text-ink">
                    {partiesById[c.buyer_id]?.name ?? "Buyer"}
                  </span>
                  <span
                    className={`shrink-0 font-serif text-[17px] leading-none tabular-nums ${
                      c.status === "bounced" ? "text-alert" : "text-ink"
                    }`}
                  >
                    {formatINRFromPaise(c.amount_paise)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11.5px] text-muted">
                  <span className="min-w-0 truncate">
                    {formatDateDDMMMYYYY(c.cheque_date)} · #{c.cheque_number} · {c.bank_name}
                  </span>
                  <div className="flex shrink-0 gap-1">
                    <Tag
                      tone={
                        c.status === "bounced"
                          ? "alert"
                          : c.status === "cleared"
                            ? "cobalt"
                            : "default"
                      }
                    >
                      {c.status}
                    </Tag>
                    {c.due_soon && c.status === "received" ? (
                      <Tag tone="cobalt">Due</Tag>
                    ) : null}
                  </div>
                </div>
              </div>
            )}
            empty={
              <EmptyState
                title={view === "week" ? "No cheques due this week" : "No cheques recorded"}
                description="Post-dated cheques do not reduce bill balances until cleared."
                action={
                  <Button variant="primary" onClick={() => setAddOpen(true)}>
                    + Add Cheque
                  </Button>
                }
              />
            }
          />
        )}
      </main>

      {/* Add Cheque Drawer */}
      <Drawer
        open={addOpen}
        onClose={() => setAddOpen(false)}
        subtitle="Does not reduce balance until cleared"
        title="Add Cheque"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Select
            label="Buyer"
            required
            placeholder="Select buyer"
            value={buyerId}
            onChange={(e) => {
              setBuyerId(e.target.value);
              setLinkedIds([]);
            }}
            options={buyers.map((b) => ({ value: b.id, label: b.name }))}
          />
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Cheque Number"
              required
              value={chequeNumber}
              onChange={(e) => setChequeNumber(e.target.value)}
              placeholder="e.g. 402189"
            />
            <Field
              label="Cheque Date"
              type="date"
              required
              value={chequeDate}
              onChange={(e) => setChequeDate(e.target.value)}
            />
          </div>
          <Field
            label="Bank Name"
            required
            value={bankName}
            onChange={(e) => setBankName(e.target.value)}
            placeholder="e.g. HDFC Bank, Ring Road"
          />
          <Field
            label="Amount (₹)"
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="e.g. 50000"
          />

          {buyerBills.length > 0 ? (
            <div className="space-y-2 border border-rule bg-paper p-3">
              <p className="micro-label text-ink">Link Bills (Optional)</p>
              <div className="max-h-40 space-y-1.5 overflow-y-auto text-[13px]">
                {buyerBills.map((b) => (
                  <label key={b.id} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={linkedIds.includes(b.id)}
                        onChange={() => toggleBill(b.id)}
                        className="h-4 w-4 accent-cobalt"
                      />
                      {b.bill_number}
                    </span>
                    <span className="tabular-nums text-muted">
                      {formatINRFromPaise(b.amount_paise)}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          {formError ? <p className="text-[13px] text-alert">{formError}</p> : null}

          <div className="flex gap-3 pt-2">
            <Button type="submit" variant="primary" fullWidth disabled={submitting}>
              {submitting ? "Saving..." : "Save Cheque"}
            </Button>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Detail & Transition Drawer */}
      <Drawer
        open={selected !== null}
        onClose={() => setSelected(null)}
        subtitle={
          selected ? `Cheque #${selected.cheque_number} · ${selected.bank_name}` : undefined
        }
        title={selected ? partiesById[selected.buyer_id]?.name ?? "Cheque" : ""}
      >
        {selected ? (
          <div className="space-y-6">
            <div className="flex items-center justify-between border-b border-rule pb-4">
              <div>
                <p className="micro-label text-muted">Amount</p>
                <p
                  className={`mt-1 font-serif text-[36px] leading-none tabular-nums ${
                    selected.status === "bounced" ? "text-alert" : "text-ink"
                  }`}
                >
                  {formatINRFromPaise(selected.amount_paise)}
                </p>
              </div>
              <Tag tone={chequeTagTone(selected)}>{selected.status}</Tag>
            </div>

            <dl className="divide-y divide-rule border border-rule bg-paper text-[14px]">
              <div className="flex justify-between px-4 py-3">
                <dt className="micro-label text-muted">Cheque Date</dt>
                <dd className="tabular-nums">{formatDateDDMMMYYYY(selected.cheque_date)}</dd>
              </div>
              <div className="flex justify-between px-4 py-3">
                <dt className="micro-label text-muted">Linked Bills</dt>
                <dd>{selected.linked_bill_ids.length || "Auto (oldest first)"}</dd>
              </div>
              {selected.bounced_reason ? (
                <div className="flex justify-between px-4 py-3">
                  <dt className="micro-label text-alert">Reason</dt>
                  <dd className="text-alert">{selected.bounced_reason}</dd>
                </div>
              ) : null}
            </dl>

            {/* State Actions */}
            {selected.status === "received" || selected.status === "deposited" ? (
              <div className="space-y-3 border-t border-rule pt-4">
                <p className="micro-label text-muted">Update Status</p>
                <div className="flex flex-wrap gap-2">
                  {selected.status === "received" ? (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => handleTransition("deposited")}
                    >
                      Mark Deposited
                    </Button>
                  ) : null}
                  <Button
                    variant="primary"
                    disabled={busy}
                    onClick={() => handleTransition("cleared")}
                  >
                    Mark Cleared (Create Payment)
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => handleTransition("cancelled", "Cancelled before deposit")}
                  >
                    Cancel Cheque
                  </Button>
                </div>
              </div>
            ) : null}

            {/* Bounce control for received/deposited/cleared */}
            {selected.status === "received" ||
            selected.status === "deposited" ||
            selected.status === "cleared" ? (
              <div className="space-y-2.5 border-t border-rule pt-4">
                <Field
                  label="Bounce Reason"
                  value={bounceReason}
                  onChange={(e) => setBounceReason(e.target.value)}
                  placeholder="e.g. Insufficient funds"
                />
                <Button
                  variant="outline"
                  fullWidth
                  disabled={busy}
                  onClick={() =>
                    handleTransition("bounced", bounceReason.trim() || "Insufficient funds")
                  }
                >
                  {selected.status === "cleared"
                    ? "Mark Bounced (Reverse Payment)"
                    : "Mark Bounced"}
                </Button>
              </div>
            ) : null}

            {/* Follow-up to clear bounced alert */}
            {selected.needs_follow_up ? (
              <form
                onSubmit={handleFollowUp}
                className="space-y-3 border border-alert bg-paper p-4"
              >
                <p className="micro-label text-alert">
                  Log Follow-Up to Clear Alert
                </p>
                <Select
                  label="Channel"
                  value={followUpChannel}
                  onChange={(e) =>
                    setFollowUpChannel(
                      e.target.value as "call" | "whatsapp" | "visit" | "broker",
                    )
                  }
                  options={[
                    { value: "call", label: "Phone Call" },
                    { value: "whatsapp", label: "WhatsApp" },
                    { value: "visit", label: "In-Person Visit" },
                    { value: "broker", label: "Via Broker (Dalal)" },
                  ]}
                />
                <Field
                  label="Outcome"
                  required
                  value={followUpOutcome}
                  onChange={(e) => setFollowUpOutcome(e.target.value)}
                  placeholder="e.g. Promised RTGS tomorrow"
                />
                <Button type="submit" variant="primary" fullWidth disabled={busy}>
                  {busy ? "Saving..." : "Log Follow-Up"}
                </Button>
              </form>
            ) : null}

            {currentUser?.role === "owner" && !selected.is_voided ? (
              <div className="border-t border-rule pt-4">
                <Button
                  variant="outline"
                  fullWidth
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await voidCheque(selected.id, bounceReason.trim() || "Voided by owner");
                      setSelected(null);
                      setBounceReason("");
                      await loadCheques();
                      setToast({ open: true, message: "Cheque voided.", tone: "cobalt" });
                    } catch (err) {
                      setToast({
                        open: true,
                        message: err instanceof Error ? err.message : "Could not void cheque.",
                        tone: "alert",
                      });
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Void Cheque (Owner Only)
                </Button>
              </div>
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
