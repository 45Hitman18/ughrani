"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Button,
  Drawer,
  EmptyState,
  Field,
  Select,
  Stat,
  Tabs,
  Tag,
  Toast,
  TopBar,
} from "@/components/ui";
import { PartyForm } from "@/components/parties/PartyForm";
import { WhatsAppReminderDrawer } from "@/components/parties/WhatsAppReminderDrawer";
import { ShareStatementDrawer } from "@/components/parties/ShareStatementDrawer";
import { BrokerPortalDrawer } from "@/components/parties/BrokerPortalDrawer";
import {
  ApiError,
  getBrokerCommission,
  getCurrentUser,
  getKhataPdfUrl,
  getParty,
  getPartyHistory,
  getPartySummary,
  listParties,
  listPayments,
  recordBrokerPayout,
  updateParty,
  updatePartyCreditLimit,
  voidBrokerPayout,
  type BrokerCommissionSummary,
  type CurrentUser,
  type Party,
  type PartyHistoryItem,
  type PartyPayload,
  type PartySummary,
  type PaymentMode,
} from "@/lib/api";
import {
  formatCommissionFromBps,
  formatDateDDMMMYYYY,
  formatINRFromPaise,
  formatRupeesInputFromPaise,
  LANGUAGE_LABELS,
  parseRupeesToPaise,
  PARTY_TYPE_LABELS,
  todayISTIso,
} from "@/lib/format";

export default function PartyProfilePage() {
  const params = useParams<{ id: string }>();
  const partyId = params?.id;

  const [party, setParty] = useState<Party | null>(null);
  const [summary, setSummary] = useState<PartySummary | null>(null);
  const [brokers, setBrokers] = useState<Party[]>([]);
  const [history, setHistory] = useState<PartyHistoryItem[]>([]);
  const [historyFilter, setHistoryFilter] = useState("all");
  const [unallocatedAdvance, setUnallocatedAdvance] = useState(0);
  const [commission, setCommission] = useState<BrokerCommissionSummary | null>(null);
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [waOpen, setWaOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [portalOpen, setPortalOpen] = useState(false);
  const [limitOpen, setLimitOpen] = useState(false);
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState("");
  const [payoutDate, setPayoutDate] = useState(todayISTIso());
  const [payoutMode, setPayoutMode] = useState<PaymentMode>("rtgs_neft");
  const [payoutRef, setPayoutRef] = useState("");
  const [newLimit, setNewLimit] = useState("");
  const [limitReason, setLimitReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{
    open: boolean;
    message: string;
    tone: "cobalt" | "alert";
  }>({ open: false, message: "", tone: "cobalt" });

  const loadData = useCallback(async () => {
    if (!partyId) return;
    setLoading(true);
    setError(null);
    try {
      const [p, s, b, h, user] = await Promise.all([
        getParty(partyId),
        getPartySummary(partyId),
        listParties({ party_type: "broker" }),
        getPartyHistory(partyId),
        getCurrentUser().catch(() => null),
      ]);
      setParty(p);
      setSummary(s);
      setBrokers(b);
      setHistory(h);
      setCurrentUser(user);
      setNewLimit(formatRupeesInputFromPaise(p.credit_limit_paise));

      if (p.party_types.includes("buyer")) {
        const pays = await listPayments(partyId).catch(() => []);
        setUnallocatedAdvance(
          pays.reduce((acc, item) => acc + (item.is_voided ? 0 : item.unallocated_advance_paise), 0),
        );
      }
      if (p.party_types.includes("broker")) {
        const comm = await getBrokerCommission(partyId).catch(() => null);
        setCommission(comm);
      } else {
        setCommission(null);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setError("Party not found in your business.");
      } else if (err instanceof ApiError && err.status === 401) {
        setError("Please sign in to view this party profile.");
      } else {
        setError(err instanceof Error ? err.message : "Could not load party.");
      }
    } finally {
      setLoading(false);
    }
  }, [partyId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleUpdate(payload: PartyPayload) {
    if (!party) return;
    setSubmitting(true);
    try {
      const { credit_limit_paise: _, ...editable } = payload;
      const updated = await updateParty(party.id, editable);
      setParty(updated);
      setEditOpen(false);
      setToast({ open: true, message: "Party updated.", tone: "cobalt" });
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

  async function handleCreditLimitSubmit(e: FormEvent) {
    e.preventDefault();
    if (!party) return;
    let paise: number | null;
    try {
      paise = parseRupeesToPaise(newLimit);
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Invalid credit limit.",
        tone: "alert",
      });
      return;
    }

    setSubmitting(true);
    try {
      const updated = await updatePartyCreditLimit(
        party.id,
        paise,
        limitReason.trim() || undefined,
      );
      setParty(updated);
      setLimitOpen(false);
      setLimitReason("");
      setToast({
        open: true,
        message: "Credit limit updated.",
        tone: "cobalt",
      });
    } catch (err) {
      setToast({
        open: true,
        message:
          err instanceof Error
            ? err.message
            : "Only owners can change credit limits.",
        tone: "alert",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecordPayout(e: FormEvent) {
    e.preventDefault();
    if (!party) return;
    let paise: number | null;
    try {
      paise = parseRupeesToPaise(payoutAmount);
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Invalid payout amount.",
        tone: "alert",
      });
      return;
    }
    if (!paise || paise <= 0) {
      setToast({ open: true, message: "Enter a payout amount > 0.", tone: "alert" });
      return;
    }

    setSubmitting(true);
    try {
      const updated = await recordBrokerPayout(party.id, {
        payout_date: payoutDate,
        amount_paise: paise,
        mode: payoutMode,
        reference_number: payoutRef.trim() || null,
      });
      setCommission(updated);
      setPayoutOpen(false);
      setPayoutAmount("");
      setPayoutRef("");
      setToast({ open: true, message: "Broker payout recorded.", tone: "cobalt" });
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not record payout.",
        tone: "alert",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVoidPayout(payoutId: string) {
    setSubmitting(true);
    try {
      const updated = await voidBrokerPayout(payoutId, "Voided from broker profile");
      setCommission(updated);
      setToast({ open: true, message: "Payout voided.", tone: "cobalt" });
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not void payout.",
        tone: "alert",
      });
    } finally {
      setSubmitting(false);
    }
  }

  const filteredHistory =
    historyFilter === "all"
      ? history
      : history.filter((item) => item.type === historyFilter);

  const brokerName = party?.primary_broker_id
    ? brokers.find((b) => b.id === party.primary_broker_id)?.name ?? "Assigned"
    : "Direct";

  return (
    <div className="min-h-screen bg-paper text-ink">
      <TopBar
        backHref="/parties"
        backLabel="← Parties"
        wordmark="Ughrani"
        rightLabel="Party Profile"
      />

      <main className="mx-auto max-w-6xl space-y-10 px-4 py-8 md:px-8 md:py-12">
        {loading ? (
          <div className="border border-rule bg-sheet px-5 py-12 text-center text-[14px] text-muted">
            Loading profile...
          </div>
        ) : error || !party ? (
          <EmptyState
            title="Profile unavailable"
            description={error ?? "Party not found."}
          />
        ) : (
          <>
            {/* Header */}
            <section className="flex flex-col justify-between gap-5 border-b border-rule pb-6 md:flex-row md:items-end">
              <div>
                <div className="mb-3 flex flex-wrap gap-2">
                  {party.party_types.map((t) => (
                    <Tag key={t} tone={t === "broker" ? "cobalt" : "default"}>
                      {PARTY_TYPE_LABELS[t] ?? t}
                    </Tag>
                  ))}
                  {party.is_voided ? <Tag tone="muted">Voided</Tag> : null}
                </div>
                <h1 className="title-mask">
                  <span className="page-title title-reveal">{party.name}</span>
                </h1>
                <p className="mt-3 text-[14px] text-muted">
                  {[party.contact_person, party.city, party.phone]
                    .filter(Boolean)
                    .join(" · ") || "No contact details recorded"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link href="/bills">
                  <Button variant="outline">+ Add Bill</Button>
                </Link>
                <Link href="/payments">
                  <Button variant="outline">Receive Payment</Button>
                </Link>
                <Link href="/calls">
                  <Button variant="outline">Log Call</Button>
                </Link>
                <Button variant="outline" onClick={() => setWaOpen(true)}>
                  WhatsApp
                </Button>
                <a
                  href={getKhataPdfUrl(party.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-[44px] items-center justify-center rounded-full border border-rule px-4 text-[13.5px] font-medium text-ink transition-colors duration-200 ease-editorial hover:border-cobalt hover:text-cobalt"
                >
                  Khata PDF
                </a>
                <Button variant="outline" onClick={() => setShareOpen(true)}>
                  Share Link
                </Button>
                {party.party_types.includes("broker") ? (
                  <Button variant="outline" onClick={() => setPortalOpen(true)}>
                    Broker Portal
                  </Button>
                ) : null}
                <Button variant="outline" onClick={() => setLimitOpen(true)}>
                  Credit Limit
                </Button>
                <Button variant="primary" onClick={() => setEditOpen(true)}>
                  Edit Party
                </Button>
              </div>
            </section>

            {/* Key stats */}
            <section className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
                <Stat
                  label="Paid"
                  value={formatINRFromPaise(summary?.paid_paise ?? 0)}
                  note="Received payments"
                  tone="cobalt"
                />
                <Stat
                  label="Collectible"
                  value={formatINRFromPaise(summary?.collectible_paise ?? 0)}
                  note={
                    (summary?.overdue_paise ?? 0) > 0
                      ? `${formatINRFromPaise(summary?.overdue_paise ?? 0)} overdue`
                      : "Open balance"
                  }
                  tone={(summary?.overdue_paise ?? 0) > 0 ? "alert" : "default"}
                />
                <Stat
                  label="Disputed"
                  value={formatINRFromPaise(summary?.disputed_paise ?? 0)}
                  note="Open disputes"
                  tone={(summary?.disputed_paise ?? 0) > 0 ? "alert" : "default"}
                />
                <Stat
                  label="Discounted"
                  value={formatINRFromPaise(summary?.discounted_paise ?? 0)}
                  note="Settled / katauti"
                />
              </div>
              <p className="text-[12px] text-muted tabular-nums">
                Total outstanding (Collectible + Disputed):{" "}
                <span className="font-medium text-ink">
                  {formatINRFromPaise(summary?.outstanding_paise ?? 0)}
                </span>{" "}
                across {summary?.bills_count ?? 0} active bill(s).
              </p>
            </section>

            {/* Details ledger */}
            <section className="space-y-3">
              <h2 className="micro-label text-muted">Party Details</h2>
              <dl className="grid border border-rule bg-sheet sm:grid-cols-2 lg:grid-cols-3">
                <div className="border-b border-rule px-5 py-4 lg:border-r">
                  <dt className="micro-label text-muted">Contact Person</dt>
                  <dd className="mt-1 text-[15px]">{party.contact_person ?? "—"}</dd>
                </div>
                <div className="border-b border-rule px-5 py-4 sm:border-l lg:border-l-0 lg:border-r">
                  <dt className="micro-label text-muted">Phone</dt>
                  <dd className="mt-1 text-[15px] tabular-nums">{party.phone ?? "—"}</dd>
                </div>
                <div className="border-b border-rule px-5 py-4 lg:border-r-0">
                  <dt className="micro-label text-muted">City</dt>
                  <dd className="mt-1 text-[15px]">{party.city ?? "—"}</dd>
                </div>
                <div className="border-b border-rule px-5 py-4 sm:border-l lg:border-l-0 lg:border-r">
                  <dt className="micro-label text-muted">GSTIN (Optional)</dt>
                  <dd className="mt-1 text-[15px] tabular-nums">{party.gstin ?? "—"}</dd>
                </div>
                <div className="border-b border-rule px-5 py-4 lg:border-r">
                  <dt className="micro-label text-muted">Primary Broker</dt>
                  <dd className="mt-1 text-[15px]">{brokerName}</dd>
                </div>
                <div className="border-b border-rule px-5 py-4 sm:border-l lg:border-l-0">
                  <dt className="micro-label text-muted">Broker Commission</dt>
                  <dd className="mt-1 text-[15px] tabular-nums">
                    {formatCommissionFromBps(party.commission_bps)}
                  </dd>
                </div>
                <div className="border-b border-rule px-5 py-4 lg:border-b-0 lg:border-r">
                  <dt className="micro-label text-muted">Credit Limit</dt>
                  <dd className="mt-1 font-serif text-[22px] leading-none tabular-nums">
                    {formatINRFromPaise(party.credit_limit_paise)}
                  </dd>
                </div>
                <div className="border-b border-rule px-5 py-4 sm:border-b-0 sm:border-l lg:border-l-0 lg:border-r">
                  <dt className="micro-label text-muted">Max Credit Days</dt>
                  <dd className="mt-1 text-[15px] tabular-nums">
                    {party.default_credit_days} days
                  </dd>
                </div>
                <div className="px-5 py-4">
                  <dt className="micro-label text-muted">Preferred Language</dt>
                  <dd className="mt-1 text-[15px]">
                    {LANGUAGE_LABELS[party.preferred_language] ?? party.preferred_language}
                  </dd>
                </div>
              </dl>
            </section>

            {/* Unallocated Advance Notice */}
            {unallocatedAdvance > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-cobalt/40 bg-sheet px-5 py-3.5 text-[14px]">
                <span>
                  Unallocated advance available:{" "}
                  <strong className="tabular-nums text-cobalt">
                    {formatINRFromPaise(unallocatedAdvance)}
                  </strong>
                </span>
                <Link href="/payments" className="micro-label text-cobalt hover:underline">
                  Apply in Payments →
                </Link>
              </div>
            ) : null}

            {/* Broker Commission & Payouts */}
            {commission ? (
              <section className="space-y-4 rounded-[14px] border border-rule bg-sheet p-5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="micro-label text-muted">
                      Broker Commission · Rate {formatCommissionFromBps(commission.commission_bps)}
                    </p>
                    <h2 className="mt-1 text-[20px] font-medium tracking-[-0.015em]">
                      Commission &amp; Payouts
                    </h2>
                  </div>
                  <Button
                    variant="primary"
                    disabled={commission.commission_due_paise <= 0}
                    onClick={() => {
                      setPayoutAmount(formatRupeesInputFromPaise(commission.commission_due_paise));
                      setPayoutOpen(true);
                    }}
                  >
                    Record Payout
                  </Button>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
                  <Stat label="Collected Cash" value={formatINRFromPaise(commission.collected_paise)} note="Basis for commission" />
                  <Stat label="Commission Earned" value={formatINRFromPaise(commission.commission_earned_paise)} />
                  <Stat label="Paid to Broker" value={formatINRFromPaise(commission.commission_paid_paise)} />
                  <Stat label="Balance Due" value={formatINRFromPaise(commission.commission_due_paise)} tone="cobalt" />
                </div>

                {commission.payouts.length > 0 ? (
                  <div className="divide-y divide-rule overflow-hidden rounded-[10px] border border-rule bg-paper">
                    {commission.payouts.map((po) => (
                      <div
                        key={po.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[14px]"
                      >
                        <div>
                          <p className="font-medium text-ink tabular-nums">
                            {formatINRFromPaise(po.amount_paise)} · {po.mode.replace("_", "/").toUpperCase()}
                          </p>
                          <p className="text-[12px] text-muted">
                            {formatDateDDMMMYYYY(po.payout_date)}
                            {po.reference_number ? ` · ${po.reference_number}` : ""}
                          </p>
                        </div>
                        {po.is_voided ? (
                          <Tag tone="muted">Voided</Tag>
                        ) : currentUser?.role === "owner" ? (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleVoidPayout(po.id)}
                            className="micro-label text-alert hover:underline"
                          >
                            Void
                          </button>
                        ) : (
                          <Tag tone="cobalt">Paid</Tag>
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            ) : null}

            {/* Real History Timeline */}
            <section className="space-y-4">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                <h2 className="micro-label text-muted">History Timeline</h2>
                <Tabs
                  ariaLabel="Filter history"
                  value={historyFilter}
                  onChange={setHistoryFilter}
                  items={[
                    { id: "all", label: "All", count: history.length },
                    { id: "bill", label: "Bills" },
                    { id: "payment", label: "Payments" },
                    { id: "dispute", label: "Disputes" },
                    { id: "cheque", label: "Cheques" },
                    { id: "follow_up", label: "Calls" },
                  ]}
                />
              </div>

              {filteredHistory.length === 0 ? (
                <EmptyState
                  title="No matching history yet"
                  description="Bills, payments, katauti deductions, disputes, cheques, and follow-up calls for this party appear here chronologically."
                />
              ) : (
                <div className="divide-y divide-rule overflow-hidden rounded-[14px] border border-rule bg-sheet">
                  {filteredHistory.map((ev) => (
                    <div
                      key={`${ev.type}-${ev.id}`}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                    >
                      <div className="min-w-0">
                        <div className="mb-1 flex items-center gap-2">
                          <Tag
                            tone={
                              ev.status === "voided"
                                ? "muted"
                                : ev.type === "dispute" || ev.status === "bounced" || ev.status === "overdue"
                                  ? "alert"
                                  : ev.type === "payment" || ev.status === "paid"
                                    ? "cobalt"
                                    : "default"
                            }
                          >
                            {ev.type.replace("_", " ")}
                          </Tag>
                          <span className="text-[12px] text-muted tabular-nums">
                            {formatDateDDMMMYYYY(ev.date)}
                          </span>
                        </div>
                        <p className="text-[15px] font-medium text-ink">{ev.title}</p>
                        <p className="text-[12px] text-muted">{ev.subtitle}</p>
                      </div>
                      <div className="text-right tabular-nums">
                        {ev.amount_paise !== null ? (
                          <p className="text-[17px] font-medium text-ink">
                            {formatINRFromPaise(ev.amount_paise)}
                          </p>
                        ) : null}
                        <p className="micro-label text-muted">{ev.status.replace("_", " ")}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <Drawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        subtitle="Edit Party"
        title={party?.name ?? ""}
      >
        {party && editOpen ? (
          <PartyForm
            mode="edit"
            initial={party}
            brokers={brokers}
            submitting={submitting}
            onSubmit={handleUpdate}
            onCancel={() => setEditOpen(false)}
          />
        ) : null}
      </Drawer>

      <Drawer
        open={limitOpen}
        onClose={() => setLimitOpen(false)}
        subtitle="Owner Only"
        title="Update Credit Limit"
      >
        <form onSubmit={handleCreditLimitSubmit} className="space-y-5">
          <Field
            label="Credit Limit (₹)"
            inputMode="numeric"
            value={newLimit}
            onChange={(e) => setNewLimit(e.target.value)}
            placeholder="e.g. 500000"
            hint="Leave blank to remove limit. Stored as integer paise."
          />
          <Field
            label="Reason (Optional)"
            value={limitReason}
            onChange={(e) => setLimitReason(e.target.value)}
            placeholder="e.g. Seasonal review"
          />
          <div className="flex gap-3 pt-2">
            <Button type="submit" variant="primary" fullWidth disabled={submitting}>
              {submitting ? "Updating..." : "Save Limit"}
            </Button>
            <Button variant="outline" onClick={() => setLimitOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </Drawer>

      <Drawer
        open={payoutOpen}
        onClose={() => setPayoutOpen(false)}
        subtitle="Settle Broker Commission"
        title="Record Payout"
      >
        <form onSubmit={handleRecordPayout} className="space-y-4">
          <Field
            label="Amount (₹)"
            inputMode="decimal"
            required
            value={payoutAmount}
            onChange={(e) => setPayoutAmount(e.target.value)}
            hint={
              commission
                ? `Balance due: ${formatINRFromPaise(commission.commission_due_paise)}`
                : undefined
            }
          />
          <Field
            label="Payout Date"
            type="date"
            required
            value={payoutDate}
            onChange={(e) => setPayoutDate(e.target.value)}
          />
          <Select
            label="Mode"
            value={payoutMode}
            onChange={(e) => setPayoutMode(e.target.value as PaymentMode)}
            options={[
              { value: "rtgs_neft", label: "RTGS / NEFT" },
              { value: "upi", label: "UPI" },
              { value: "cash", label: "Cash" },
              { value: "angadia", label: "Angadia" },
            ]}
          />
          <Field
            label="Reference (Optional)"
            value={payoutRef}
            onChange={(e) => setPayoutRef(e.target.value)}
            placeholder="UTR / UPI ref"
          />
          <Button type="submit" variant="primary" fullWidth disabled={submitting}>
            {submitting ? "Saving..." : "Save Payout"}
          </Button>
        </form>
      </Drawer>

      <Toast
        open={toast.open}
        message={toast.message}
        tone={toast.tone}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />

      {party && party.party_types.includes("broker") ? (
        <BrokerPortalDrawer
          open={portalOpen}
          onClose={() => setPortalOpen(false)}
          brokerId={party.id}
          brokerName={party.name}
          phone={party.phone}
          onNotify={(message, tone) =>
            setToast({
              open: true,
              message,
              tone: tone === "alert" ? "alert" : "cobalt",
            })
          }
        />
      ) : null}

      {party ? (
        <ShareStatementDrawer
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          partyId={party.id}
          partyName={party.name}
          phone={party.phone}
          onNotify={(message, tone) =>
            setToast({
              open: true,
              message,
              tone: tone === "alert" ? "alert" : "cobalt",
            })
          }
        />
      ) : null}

      {party ? (
        <WhatsAppReminderDrawer
          open={waOpen}
          onClose={() => setWaOpen(false)}
          partyId={party.id}
          preferredLanguage={party.preferred_language}
          onLogged={(recipient) =>
            setToast({
              open: true,
              message: `WhatsApp reminder logged for ${recipient}.`,
              tone: "cobalt",
            })
          }
        />
      ) : null}
    </div>
  );
}
