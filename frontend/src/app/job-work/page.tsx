"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Button,
  DataTable,
  Drawer,
  EmptyState,
  Field,
  Select,
  Stat,
  Tabs,
  Tag,
  Toast,
  TopBar,
  type Column,
} from "@/components/ui";
import { AttachmentPanel } from "@/components/AttachmentPanel";
import {
  ApiError,
  closeChallan,
  createChallan,
  getCurrentUser,
  getJobWorkDashboard,
  getMillStatement,
  getMillStatementPdfUrl,
  listChallanReceipts,
  listChallans,
  listParties,
  recordChallanReceipt,
  voidChallan,
  voidChallanReceipt,
  type Challan,
  type ChallanReceiptItem,
  type CurrentUser,
  type JobWorkDashboard,
  type JobWorkProcess,
  type MillStatement,
  type Party,
} from "@/lib/api";
import {
  formatDateDDMMMYYYY,
  formatINRFromPaise,
  parseRupeesToPaise,
  todayISTIso,
} from "@/lib/format";
import { useI18n } from "@/lib/i18n";

const PROCESS_DEFAULTS: Record<JobWorkProcess, string> = {
  bleaching: "3.5",
  dyeing: "4.5",
  printing: "5.0",
  embroidery: "2.0",
  stitching: "1.5",
};

type ReceiptDraftLine = {
  challan_id: string;
  lot_number: string;
  colour: string;
  fresh_qty: string;
  damaged_qty: string;
  notes: string;
};

export default function JobWorkPage() {
  const { t } = useI18n();
  const [challans, setChallans] = useState<Challan[]>([]);
  const [receipts, setReceipts] = useState<ChallanReceiptItem[]>([]);
  const [mills, setMills] = useState<Party[]>([]);
  const [dash, setDash] = useState<JobWorkDashboard | null>(null);
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);

  const [section, setSection] = useState("challans");
  const [millFilter, setMillFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Outward Challan Drawer
  const [addOpen, setAddOpen] = useState(false);
  const [chNumber, setChNumber] = useState("");
  const [chDate, setChDate] = useState(todayISTIso());
  const [chMillId, setChMillId] = useState("");
  const [chProcess, setChProcess] = useState<JobWorkProcess>("dyeing");
  const [chUnit, setChUnit] = useState<"meters" | "kg">("meters");
  const [chQty, setChQty] = useState("");
  const [chLot, setChLot] = useState("");
  const [chRate, setChRate] = useState("");
  const [chShrink, setChShrink] = useState(PROCESS_DEFAULTS.dyeing);
  const [chExpectedDate, setChExpectedDate] = useState("");

  // Inward Receipt Drawer (multi-challan delivery)
  const [recOpen, setRecOpen] = useState(false);
  const [recNumber, setRecNumber] = useState("");
  const [recDate, setRecDate] = useState(todayISTIso());
  const [recLines, setRecLines] = useState<ReceiptDraftLine[]>([
    { challan_id: "", lot_number: "", colour: "", fresh_qty: "", damaged_qty: "0", notes: "" },
  ]);
  const [ownerConfirm, setOwnerConfirm] = useState(false);
  const [proofChallan, setProofChallan] = useState<Challan | null>(null);

  // Statement state
  const today = todayISTIso();
  const [stmtMill, setStmtMill] = useState("");
  const [stmtYear, setStmtYear] = useState(today.slice(0, 4));
  const [stmtMonth, setStmtMonth] = useState(String(Number(today.slice(5, 7))));
  const [shortRate, setShortRate] = useState("0");
  const [dmgRate, setDmgRate] = useState("0");
  const [statement, setStatement] = useState<MillStatement | null>(null);

  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{
    open: boolean;
    message: string;
    tone: "cobalt" | "alert";
  }>({ open: false, message: "", tone: "cobalt" });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rows, recs, d] = await Promise.all([
        listChallans({
          mill_id: millFilter || undefined,
          status: statusFilter,
        }),
        listChallanReceipts(millFilter || undefined),
        getJobWorkDashboard(),
      ]);
      setChallans(rows);
      setReceipts(recs);
      setDash(d);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Please sign in to view job-work records.");
      } else {
        setError(err instanceof Error ? err.message : "Could not load job-work.");
      }
    } finally {
      setLoading(false);
    }
  }, [millFilter, statusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    async function loadMeta() {
      try {
        const [user, list] = await Promise.all([
          getCurrentUser(),
          listParties({ party_type: "job_worker" }),
        ]);
        setCurrentUser(user);
        setMills(list);
        if (list.length > 0 && !stmtMill) setStmtMill(list[0].id);
      } catch {
        // handled by loadAll
      }
    }
    loadMeta();
  }, [stmtMill]);

  async function handleCreateChallan(e: FormEvent) {
    e.preventDefault();
    let ratePaise = 0;
    try {
      ratePaise = parseRupeesToPaise(chRate) ?? 0;
    } catch {
      setToast({ open: true, message: "Invalid rate per unit.", tone: "alert" });
      return;
    }
    setBusy(true);
    try {
      await createChallan({
        challan_number: chNumber.trim(),
        challan_date: chDate,
        job_worker_id: chMillId,
        process: chProcess,
        unit: chUnit,
        sent_qty: chQty.trim(),
        lot_number: chLot.trim() || null,
        rate_per_unit_paise: ratePaise,
        allowed_shrinkage_pct: chShrink.trim() || null,
        expected_return_date: chExpectedDate || null,
      });
      setAddOpen(false);
      setChNumber("");
      setChQty("");
      setChLot("");
      setChRate("");
      setToast({ open: true, message: "Outward challan created.", tone: "cobalt" });
      await loadAll();
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not create challan.",
        tone: "alert",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordReceipt(e: FormEvent) {
    e.preventDefault();
    const valid = recLines.filter((l) => l.challan_id);
    if (valid.length === 0) {
      setToast({ open: true, message: "Select at least one challan.", tone: "alert" });
      return;
    }
    setBusy(true);
    try {
      await recordChallanReceipt({
        receipt_number: recNumber.trim(),
        receipt_date: recDate,
        lines: valid.map((l) => ({
          challan_id: l.challan_id,
          lot_number: l.lot_number.trim() || null,
          colour: l.colour.trim() || null,
          fresh_qty: l.fresh_qty.trim() || "0",
          damaged_qty: l.damaged_qty.trim() || "0",
          notes: l.notes.trim() || null,
        })),
        owner_confirm_over_receipt: ownerConfirm,
      });
      setRecOpen(false);
      setRecNumber("");
      setOwnerConfirm(false);
      setRecLines([
        { challan_id: "", lot_number: "", colour: "", fresh_qty: "", damaged_qty: "0", notes: "" },
      ]);
      setToast({ open: true, message: "Inward receipt recorded.", tone: "cobalt" });
      await loadAll();
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not save receipt.",
        tone: "alert",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCloseChallan(ch: Challan) {
    setBusy(true);
    try {
      const closed = await closeChallan(ch.id);
      setToast({
        open: true,
        message: `Closed ${closed.challan_number}: shrinkage ${closed.actual_shrinkage_pct}%, shortage ${closed.shortage_qty}.`,
        tone: closed.shrinkage_above_limit ? "alert" : "cobalt",
      });
      await loadAll();
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not close challan.",
        tone: "alert",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadStatement(e: FormEvent) {
    e.preventDefault();
    if (!stmtMill) return;
    let shortPaise = 0;
    let dmgPaise = 0;
    try {
      shortPaise = parseRupeesToPaise(shortRate) ?? 0;
      dmgPaise = parseRupeesToPaise(dmgRate) ?? 0;
    } catch {
      setToast({ open: true, message: "Invalid recovery rate.", tone: "alert" });
      return;
    }
    setBusy(true);
    try {
      const res = await getMillStatement({
        mill_id: stmtMill,
        year: Number(stmtYear),
        month: Number(stmtMonth),
        shortage_recovery_rate_paise: shortPaise,
        damage_recovery_rate_paise: dmgPaise,
      });
      setStatement(res);
    } catch (err) {
      setToast({
        open: true,
        message: err instanceof Error ? err.message : "Could not load statement.",
        tone: "alert",
      });
    } finally {
      setBusy(false);
    }
  }

  const columns: Column<Challan>[] = useMemo(
    () => [
      {
        key: "challan",
        header: "Challan",
        render: (c) => (
          <div>
            <p className="font-medium text-ink">{c.challan_number}</p>
            <p className="text-[12px] text-muted">
              {formatDateDDMMMYYYY(c.challan_date)} · {c.process}
            </p>
          </div>
        ),
      },
      {
        key: "mill",
        header: "Mill",
        render: (c) => (
          <div>
            <p className="font-serif text-[18px] leading-tight text-ink">{c.mill_name}</p>
            <p className="text-[12px] text-muted">{c.lot_number ?? "—"}</p>
          </div>
        ),
      },
      {
        key: "qty",
        header: "Sent / Pending",
        align: "right",
        render: (c) => (
          <div className="tabular-nums">
            <p>{c.sent_qty} {c.unit}</p>
            <p className="text-[12px] text-muted">Pending: {c.pending_qty}</p>
          </div>
        ),
      },
      {
        key: "shrink",
        header: "Shrinkage",
        align: "right",
        render: (c) => (
          <span className={c.shrinkage_above_limit ? "font-medium text-alert" : "text-muted"}>
            {c.actual_shrinkage_pct ? `${c.actual_shrinkage_pct}%` : `Allow ${c.allowed_shrinkage_pct}%`}
          </span>
        ),
      },
      {
        key: "status",
        header: "Status",
        render: (c) => (
          <Tag
            tone={
              c.is_late || c.shrinkage_above_limit
                ? "alert"
                : c.status === "partial"
                  ? "cobalt"
                  : c.status === "closed"
                    ? "muted"
                    : "default"
            }
          >
            {c.display_status}
          </Tag>
        ),
      },
      {
        key: "action",
        header: "Action",
        align: "right",
        render: (c) => (
          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setProofChallan(c)}
              className="micro-label text-ink hover:text-cobalt hover:underline"
            >
              Proof
            </button>
            {c.status !== "closed" ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleCloseChallan(c)}
                className="micro-label text-cobalt hover:underline"
              >
                Close
              </button>
            ) : (
              <span className="text-[12px] text-muted tabular-nums">
                Short: {c.shortage_qty ?? "0"}
              </span>
            )}
            {currentUser?.role === "owner" ? (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await voidChallan(c.id, "Voided from job-work list");
                    setToast({ open: true, message: `Challan ${c.challan_number} voided.`, tone: "cobalt" });
                    await loadAll();
                  } catch (err) {
                    setToast({
                      open: true,
                      message: err instanceof Error ? err.message : "Could not void challan.",
                      tone: "alert",
                    });
                  } finally {
                    setBusy(false);
                  }
                }}
                className="micro-label text-alert hover:underline"
              >
                Void
              </button>
            ) : null}
          </div>
        ),
      },
    ],
    [busy],
  );

  const statementPdfUrl = statement
    ? getMillStatementPdfUrl({
        mill_id: statement.mill_id,
        year: statement.year,
        month: statement.month,
        shortage_recovery_rate_paise: statement.shortage_recovery_rate_paise,
        damage_recovery_rate_paise: statement.damage_recovery_rate_paise,
      })
    : "";

  return (
    <div className="min-h-screen bg-paper text-ink">
      <TopBar
        backHref="/"
        backLabel="← Home"
        wordmark="Ughrani"
        rightLabel="Operations · Job-Work"
      />

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 md:px-8 md:py-12">
        <div className="flex flex-col justify-between gap-4 border-b border-rule pb-6 md:flex-row md:items-end">
          <div>
            <p className="micro-label mb-2 text-muted">
              {t("jobWork.eyebrow")}
            </p>
            <h1 className="title-mask">
              <span className="page-title title-reveal">{t("jobWork.title")}</span>
            </h1>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Button variant="outline" onClick={() => setRecOpen(true)}>
              {t("jobWork.inwardReceipt")}
            </Button>
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              {t("jobWork.outwardChallan")}
            </Button>
          </div>
        </div>

        {/* Job-Work Dashboard Summary */}
        {dash ? (
          <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
            <Stat
              className="col-span-2 sm:col-span-1"
              label="Mills Holding Cloth"
              value={String(dash.cloth_at_mills.length)}
              note={
                dash.cloth_at_mills
                  .slice(0, 2)
                  .map((m) => `${m.mill_name}: ${m.pending_qty}`)
                  .join(" · ") || "No open challans"
              }
              tone="cobalt"
            />
            <Stat
              label="Late Challans"
              value={String(dash.late_challans.length)}
              note="Past expected return date"
              tone={dash.late_challans.length > 0 ? "alert" : "default"}
            />
            <Stat
              label="Shrinkage Above Limit"
              value={String(dash.high_shrinkage_challans.length)}
              note="Closed challans over allowed %"
              tone={dash.high_shrinkage_challans.length > 0 ? "alert" : "default"}
            />
          </section>
        ) : null}

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <Tabs
              ariaLabel="Job-work sections"
              value={section}
              onChange={setSection}
              items={[
                { id: "challans", label: t("jobWork.tabChallans"), count: challans.length },
                { id: "receipts", label: t("jobWork.tabReceipts"), count: receipts.length },
                { id: "statement", label: t("jobWork.tabStatement") },
              ]}
            />
            {section === "challans" || section === "receipts" ? (
              <select
                aria-label="Filter by Mill"
                value={millFilter}
                onChange={(e) => setMillFilter(e.target.value)}
                className="h-[44px] w-full appearance-none rounded-full border border-rule bg-sheet pl-4 pr-9 text-[14px] text-ink transition-colors duration-150 focus:border-cobalt focus:outline-none sm:w-48"
              >
                <option value="">All Mills</option>
                {mills.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          {section === "challans" ? (
            <Tabs
              ariaLabel="Filter challans by status"
              value={statusFilter}
              onChange={setStatusFilter}
              items={[
                { id: "all", label: "All" },
                { id: "open", label: "Open" },
                { id: "partial", label: "Partial" },
                { id: "closed", label: "Closed" },
                { id: "late", label: "Late" },
              ]}
            />
          ) : null}
        </div>

        {section === "receipts" ? (
          <section className="space-y-4">
            {receipts.length === 0 ? (
              <EmptyState
                title="No inward receipts yet"
                description="Record cloth returned from job-work mills to see delivery history here."
                action={
                  <Button variant="primary" onClick={() => setRecOpen(true)}>
                    {t("jobWork.inwardReceipt")}
                  </Button>
                }
              />
            ) : (
              <div className="divide-y divide-rule border border-rule bg-sheet">
                {receipts.map((r) => (
                  <div
                    key={r.id}
                    className={`space-y-2.5 p-4 ${r.is_voided ? "opacity-65" : ""}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-serif text-[18px] leading-tight text-ink">
                          {r.receipt_number} · {r.mill_name}
                        </p>
                        <p className="text-[12px] text-muted">
                          {formatDateDDMMMYYYY(r.receipt_date)} · Fresh {r.fresh_total} · Damaged{" "}
                          {r.damaged_total}
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5">
                        {r.is_voided ? (
                          <Tag tone="alert">Voided</Tag>
                        ) : (
                          <Tag tone="cobalt">Received</Tag>
                        )}
                        {!r.is_voided && currentUser?.role === "owner" ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              const reason = window.prompt(
                                `Reason for voiding receipt ${r.receipt_number}?`,
                              );
                              if (!reason || reason.trim().length < 3) return;
                              setBusy(true);
                              try {
                                await voidChallanReceipt(r.id, reason.trim());
                                setToast({
                                  open: true,
                                  message: `Receipt ${r.receipt_number} voided.`,
                                  tone: "cobalt",
                                });
                                await loadAll();
                              } catch (err) {
                                setToast({
                                  open: true,
                                  message:
                                    err instanceof Error
                                      ? err.message
                                      : "Could not void receipt.",
                                  tone: "alert",
                                });
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="micro-label text-alert hover:underline"
                          >
                            Void
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <div className="divide-y divide-rule/40 rounded-[8px] border border-rule bg-paper text-[12.5px] tabular-nums">
                      {r.lines.map((line) => (
                        <div
                          key={line.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                        >
                          <span className="text-ink">
                            Challan <strong>{line.challan_number}</strong>
                            {line.lot_number ? ` · Lot ${line.lot_number}` : ""}
                            {line.colour ? ` · ${line.colour}` : ""}
                          </span>
                          <span className="text-muted">
                            Fresh {line.fresh_qty} {line.unit === "kg" ? "kg" : "m"}
                            {Number(line.damaged_qty) > 0
                              ? ` · Dmg ${line.damaged_qty}`
                              : ""}
                          </span>
                        </div>
                      ))}
                    </div>

                    {r.is_voided && r.voided_reason ? (
                      <p className="text-[12px] text-alert">
                        Void reason: {r.voided_reason}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : section === "statement" ? (
          <section className="space-y-6">
            <form
              onSubmit={handleLoadStatement}
              className="grid gap-4 border border-rule bg-sheet p-5 sm:grid-cols-2 lg:grid-cols-5"
            >
              <Select
                label="Mill"
                value={stmtMill}
                onChange={(e) => setStmtMill(e.target.value)}
                options={mills.map((m) => ({ value: m.id, label: m.name }))}
              />
              <Field
                label="Year"
                type="number"
                value={stmtYear}
                onChange={(e) => setStmtYear(e.target.value)}
              />
              <Field
                label="Month (1-12)"
                type="number"
                min={1}
                max={12}
                value={stmtMonth}
                onChange={(e) => setStmtMonth(e.target.value)}
              />
              <Field
                label="Shortage Recovery (₹/u)"
                inputMode="decimal"
                value={shortRate}
                onChange={(e) => setShortRate(e.target.value)}
              />
              <Field
                label="Damage Recovery (₹/u)"
                inputMode="decimal"
                value={dmgRate}
                onChange={(e) => setDmgRate(e.target.value)}
              />
              <div className="sm:col-span-2 lg:col-span-5 flex flex-wrap gap-3">
                <Button type="submit" variant="primary" disabled={busy}>
                  Calculate Statement
                </Button>
                {statement ? (
                  <a
                    href={statementPdfUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-[44px] items-center justify-center rounded-[2px] border border-cobalt px-5 text-[14px] font-medium text-cobalt hover:bg-cobalt hover:text-white"
                  >
                    Download PDF
                  </a>
                ) : null}
              </div>
            </form>

            {statement ? (
              <div className="divide-y divide-rule border border-rule bg-sheet text-[15px] tabular-nums">
                <div className="flex justify-between px-5 py-3.5">
                  <span className="text-muted">Fresh Received</span>
                  <span>{statement.fresh_qty}</span>
                </div>
                <div className="flex justify-between px-5 py-3.5">
                  <span className="text-muted">Gross Charges (Fresh × Rate)</span>
                  <span>{formatINRFromPaise(statement.gross_paise)}</span>
                </div>
                <div className="flex justify-between px-5 py-3.5">
                  <span className="text-muted">
                    Shortage Recovery ({statement.shortage_qty})
                  </span>
                  <span className="text-alert">
                    - {formatINRFromPaise(statement.shortage_recovery_paise)}
                  </span>
                </div>
                <div className="flex justify-between px-5 py-3.5">
                  <span className="text-muted">
                    Damage Recovery ({statement.damaged_qty})
                  </span>
                  <span className="text-alert">
                    - {formatINRFromPaise(statement.damage_recovery_paise)}
                  </span>
                </div>
                <div className="flex justify-between px-5 py-4 font-medium">
                  <span>Net Payable</span>
                  <span className="font-serif text-[26px] leading-none text-cobalt">
                    {formatINRFromPaise(statement.net_payable_paise)}
                  </span>
                </div>
              </div>
            ) : null}
          </section>
        ) : (
          <section className="space-y-4">
            {error ? (
              <EmptyState title="Unable to load challans" description={error} />
            ) : loading ? (
              <div className="border border-rule bg-sheet px-5 py-10 text-center text-[14px] text-muted">
                Loading challans...
              </div>
            ) : (
              <DataTable
                columns={columns}
                rows={challans}
                rowKey={(c) => c.id}
                renderMobileRow={(c) => (
                  <div className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate font-serif text-[16px] leading-tight text-ink">
                        {c.challan_number} · {c.mill_name}
                      </span>
                      <span className="shrink-0 text-[12px] font-medium tabular-nums text-ink">
                        {c.pending_qty} {c.unit === "kg" ? "kg" : "m"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11.5px] text-muted">
                      <span className="min-w-0 truncate">
                        {formatDateDDMMMYYYY(c.challan_date)} · {c.process}
                        {c.lot_number ? ` · ${c.lot_number}` : ""}
                      </span>
                      <div className="flex shrink-0 items-center gap-2">
                        <Tag
                          tone={
                            c.is_late || c.shrinkage_above_limit
                              ? "alert"
                              : c.status === "closed"
                                ? "cobalt"
                                : "default"
                          }
                        >
                          {c.display_status}
                        </Tag>
                        <button
                          type="button"
                          onClick={() => setProofChallan(c)}
                          className="micro-label text-cobalt hover:underline"
                        >
                          Proof
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                empty={
                  <EmptyState
                    title="No challans match this filter"
                    description="Send grey cloth to a job-work mill to start tracking returns and shrinkage."
                    action={
                      <Button variant="primary" onClick={() => setAddOpen(true)}>
                        + Outward Challan
                      </Button>
                    }
                  />
                }
              />
            )}
          </section>
        )}
      </main>

      {/* Outward Challan Drawer */}
      <Drawer
        open={addOpen}
        onClose={() => setAddOpen(false)}
        subtitle="Outward Dispatch"
        title="New Challan"
      >
        <form onSubmit={handleCreateChallan} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Challan No"
              required
              value={chNumber}
              onChange={(e) => setChNumber(e.target.value)}
              placeholder="DC-201"
            />
            <Field
              label="Date"
              type="date"
              required
              value={chDate}
              onChange={(e) => setChDate(e.target.value)}
            />
          </div>
          <Select
            label="Mill"
            required
            placeholder="Select mill"
            value={chMillId}
            onChange={(e) => setChMillId(e.target.value)}
            options={mills.map((m) => ({ value: m.id, label: m.name }))}
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Process"
              value={chProcess}
              onChange={(e) => {
                const proc = e.target.value as JobWorkProcess;
                setChProcess(proc);
                setChShrink(PROCESS_DEFAULTS[proc]);
              }}
              options={[
                { value: "bleaching", label: "Bleaching (3.5%)" },
                { value: "dyeing", label: "Dyeing (4.5%)" },
                { value: "printing", label: "Printing (5%)" },
                { value: "embroidery", label: "Embroidery (2%)" },
                { value: "stitching", label: "Stitching (1.5%)" },
              ]}
            />
            <Select
              label="Unit"
              value={chUnit}
              onChange={(e) => setChUnit(e.target.value as "meters" | "kg")}
              options={[
                { value: "meters", label: "Meters" },
                { value: "kg", label: "Kg" },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Quantity"
              inputMode="decimal"
              required
              value={chQty}
              onChange={(e) => setChQty(e.target.value)}
              placeholder="1000"
            />
            <Field
              label="Rate / Unit (₹)"
              inputMode="decimal"
              required
              value={chRate}
              onChange={(e) => setChRate(e.target.value)}
              placeholder="12"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Lot / Design No"
              value={chLot}
              onChange={(e) => setChLot(e.target.value)}
              placeholder="LOT-42"
            />
            <Field
              label="Allowed Shrinkage %"
              inputMode="decimal"
              value={chShrink}
              onChange={(e) => setChShrink(e.target.value)}
            />
          </div>
          <Field
            label="Expected Return Date"
            type="date"
            value={chExpectedDate}
            onChange={(e) => setChExpectedDate(e.target.value)}
          />
          <Button type="submit" variant="primary" fullWidth disabled={busy}>
            {busy ? "Saving..." : "Save Challan"}
          </Button>
        </form>
      </Drawer>

      {/* Inward Receipt Drawer (multi-challan) */}
      <Drawer
        open={recOpen}
        onClose={() => setRecOpen(false)}
        subtitle="Supports lines from multiple challans"
        title="Inward Receipt"
      >
        <form onSubmit={handleRecordReceipt} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Receipt No"
              required
              value={recNumber}
              onChange={(e) => setRecNumber(e.target.value)}
              placeholder="GRN-501"
            />
            <Field
              label="Receipt Date"
              type="date"
              required
              value={recDate}
              onChange={(e) => setRecDate(e.target.value)}
            />
          </div>

          <div className="space-y-3">
            {recLines.map((line, idx) => (
              <div key={idx} className="space-y-2.5 border border-rule bg-paper p-3">
                <div className="flex items-center justify-between">
                  <p className="micro-label text-muted">Line {idx + 1}</p>
                  {recLines.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => setRecLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="micro-label text-alert"
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
                <Select
                  label="Challan"
                  required
                  placeholder="Select challan"
                  value={line.challan_id}
                  onChange={(e) =>
                    setRecLines((prev) =>
                      prev.map((l, i) => (i === idx ? { ...l, challan_id: e.target.value } : l)),
                    )
                  }
                  options={challans.map((c) => ({
                    value: c.id,
                    label: `${c.challan_number} · ${c.mill_name} (pend ${c.pending_qty})`,
                  }))}
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <Field
                    label="Fresh Qty"
                    inputMode="decimal"
                    value={line.fresh_qty}
                    onChange={(e) =>
                      setRecLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, fresh_qty: e.target.value } : l)),
                      )
                    }
                  />
                  <Field
                    label="Damaged / Seconds"
                    inputMode="decimal"
                    value={line.damaged_qty}
                    onChange={(e) =>
                      setRecLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, damaged_qty: e.target.value } : l)),
                      )
                    }
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <Field
                    label="Lot"
                    value={line.lot_number}
                    onChange={(e) =>
                      setRecLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, lot_number: e.target.value } : l)),
                      )
                    }
                  />
                  <Field
                    label="Colour"
                    value={line.colour}
                    onChange={(e) =>
                      setRecLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, colour: e.target.value } : l)),
                      )
                    }
                  />
                </div>
              </div>
            ))}
            <Button
              variant="outline"
              fullWidth
              onClick={() =>
                setRecLines((prev) => [
                  ...prev,
                  { challan_id: "", lot_number: "", colour: "", fresh_qty: "", damaged_qty: "0", notes: "" },
                ])
              }
            >
              + Add Another Challan Line
            </Button>
          </div>

          {currentUser?.role === "owner" ? (
            <label className="flex items-center gap-2 text-[13px] text-ink">
              <input
                type="checkbox"
                checked={ownerConfirm}
                onChange={(e) => setOwnerConfirm(e.target.checked)}
                className="h-4 w-4 accent-cobalt"
              />
              Owner confirmation if receiving more than sent
            </label>
          ) : null}

          <Button type="submit" variant="primary" fullWidth disabled={busy}>
            {busy ? "Saving..." : "Save Inward Receipt"}
          </Button>
        </form>
      </Drawer>

      <Drawer
        open={Boolean(proofChallan)}
        onClose={() => setProofChallan(null)}
        title={proofChallan ? `Challan ${proofChallan.challan_number} Proof` : "Proof"}
        subtitle="Snap delivery challan or damaged cloth photos on phone."
      >
        {proofChallan ? (
          <AttachmentPanel
            entityType="challan"
            entityId={proofChallan.id}
            defaultCategory="challan"
            isOwner={currentUser?.role === "owner"}
            onNotify={(message, tone) =>
              setToast({
                open: true,
                message,
                tone: tone === "alert" ? "alert" : "cobalt",
              })
            }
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
