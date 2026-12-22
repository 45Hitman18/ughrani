"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button, Drawer, Field } from "@/components/ui";
import {
  ApiError,
  checkBillWarnings,
  createBill,
  type Bill,
  type BillWarning,
  type CurrentUser,
  type Party,
} from "@/lib/api";
import { formatINRFromPaise, parseRupeesToPaise, todayISTIso } from "@/lib/format";

export interface QuickAddBillDrawerProps {
  open: boolean;
  onClose: () => void;
  buyers: Party[];
  currentUser: CurrentUser | null;
  onCreated: (bill: Bill, keepOpen: boolean) => void;
}

export function QuickAddBillDrawer({
  open,
  onClose,
  buyers,
  currentUser,
  onCreated,
}: QuickAddBillDrawerProps) {
  const buyerInputRef = useRef<HTMLInputElement>(null);
  const billNumberRef = useRef<HTMLInputElement>(null);

  const [buyerQuery, setBuyerQuery] = useState("");
  const [selectedBuyer, setSelectedBuyer] = useState<Party | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);

  const [billNumber, setBillNumber] = useState("");
  const [billDate, setBillDate] = useState(todayISTIso());
  const [amount, setAmount] = useState("");
  const [creditDays, setCreditDays] = useState("60");
  const [transportName, setTransportName] = useState("");
  const [lrNumber, setLrNumber] = useState("");
  const [baleCount, setBaleCount] = useState("");

  const [warnings, setWarnings] = useState<BillWarning[]>([]);
  const [projectedPaise, setProjectedPaise] = useState<number | null>(null);
  const [overrideChecked, setOverrideChecked] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isOwner = currentUser?.role === "owner";

  useEffect(() => {
    if (open) {
      setError(null);
      window.setTimeout(() => buyerInputRef.current?.focus(), 60);
    }
  }, [open]);

  const filteredBuyers = useMemo(() => {
    const q = buyerQuery.trim().toLowerCase();
    if (!q) return buyers.slice(0, 8);
    return buyers
      .filter(
        (b) =>
          b.name.toLowerCase().includes(q) ||
          (b.city ?? "").toLowerCase().includes(q) ||
          (b.phone ?? "").toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [buyers, buyerQuery]);

  // Live warning check when buyer and valid amount are entered
  useEffect(() => {
    if (!open || !selectedBuyer) {
      setWarnings([]);
      setProjectedPaise(null);
      return;
    }

    let paise: number | null = null;
    try {
      paise = parseRupeesToPaise(amount);
    } catch {
      setWarnings([]);
      return;
    }

    if (!paise || paise <= 0) {
      setWarnings([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const res = await checkBillWarnings(selectedBuyer.id, paise!);
        setWarnings(res.warnings);
        setProjectedPaise(res.projected_outstanding_paise);
      } catch {
        // Backend will still enforce on submit
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [open, selectedBuyer, amount]);

  function selectBuyer(buyer: Party) {
    setSelectedBuyer(buyer);
    setBuyerQuery(buyer.name);
    setCreditDays(String(buyer.default_credit_days ?? 60));
    setDropdownOpen(false);
    setOverrideChecked(false);
    setOverrideReason("");
    window.setTimeout(() => billNumberRef.current?.focus(), 20);
  }

  function handleBuyerKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!dropdownOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      setDropdownOpen(true);
      return;
    }
    if (!filteredBuyers.length) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIdx((idx) => (idx + 1) % filteredBuyers.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIdx(
        (idx) => (idx - 1 + filteredBuyers.length) % filteredBuyers.length,
      );
    } else if (e.key === "Enter" && dropdownOpen) {
      e.preventDefault();
      selectBuyer(filteredBuyers[highlightedIdx] ?? filteredBuyers[0]);
    } else if (e.key === "Escape") {
      setDropdownOpen(false);
    }
  }

  function resetForNext() {
    setBillNumber("");
    setAmount("");
    setTransportName("");
    setLrNumber("");
    setBaleCount("");
    setWarnings([]);
    setProjectedPaise(null);
    setOverrideChecked(false);
    setOverrideReason("");
    setError(null);
    window.setTimeout(() => billNumberRef.current?.focus(), 30);
  }

  async function submitBill(keepOpen: boolean) {
    setError(null);
    if (!selectedBuyer) {
      setError("Select a buyer first.");
      buyerInputRef.current?.focus();
      return;
    }
    if (!billNumber.trim()) {
      setError("Bill number is required.");
      billNumberRef.current?.focus();
      return;
    }

    let amountPaise: number | null;
    try {
      amountPaise = parseRupeesToPaise(amount);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Enter a valid amount.");
      return;
    }
    if (!amountPaise || amountPaise <= 0) {
      setError("Amount must be greater than zero.");
      return;
    }

    const parsedDays = Number(creditDays);
    if (!Number.isInteger(parsedDays) || parsedDays < 0 || parsedDays > 365) {
      setError("Credit days must be between 0 and 365.");
      return;
    }

    const parsedBales = baleCount.trim() ? Number(baleCount) : null;
    if (parsedBales !== null && (!Number.isInteger(parsedBales) || parsedBales < 0)) {
      setError("Bales must be a non-negative whole number.");
      return;
    }

    if (warnings.length > 0) {
      if (!isOwner) {
        setError("Only the owner can override credit or 75+ day overdue warnings.");
        return;
      }
      if (!overrideChecked || overrideReason.trim().length < 3) {
        setError("Tick override and enter a reason (min 3 characters).");
        return;
      }
    }

    setSubmitting(true);
    try {
      const bill = await createBill({
        bill_number: billNumber.trim(),
        bill_date: billDate,
        buyer_id: selectedBuyer.id,
        broker_id: selectedBuyer.primary_broker_id,
        amount_paise: amountPaise,
        credit_days: parsedDays,
        transport_name: transportName.trim() || null,
        lr_number: lrNumber.trim() || null,
        bale_count: parsedBales,
        override_warnings: warnings.length > 0 ? overrideChecked : false,
        override_reason:
          warnings.length > 0 && overrideChecked ? overrideReason.trim() : null,
      });
      onCreated(bill, keepOpen);
      if (keepOpen) {
        resetForNext();
      } else {
        setBillNumber("");
        setAmount("");
        setTransportName("");
        setLrNumber("");
        setBaleCount("");
        setWarnings([]);
        setOverrideChecked(false);
        setOverrideReason("");
        onClose();
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : "Could not save bill.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    submitBill(false);
  }

  function handleFormKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      submitBill(true);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      subtitle="Quick Add · Ctrl+Enter for Add Next"
      title="New Bill"
    >
      <form
        onSubmit={handleFormSubmit}
        onKeyDown={handleFormKeyDown}
        className="space-y-4"
      >
        {/* Searchable Buyer Combobox */}
        <div className="relative flex flex-col gap-1.5">
          <label htmlFor="bill-buyer-search" className="micro-label text-ink">
            Buyer
          </label>
          <input
            ref={buyerInputRef}
            id="bill-buyer-search"
            type="text"
            autoComplete="off"
            value={buyerQuery}
            onFocus={() => setDropdownOpen(true)}
            onBlur={() => window.setTimeout(() => setDropdownOpen(false), 120)}
            onChange={(e) => {
              setBuyerQuery(e.target.value);
              setSelectedBuyer(null);
              setHighlightedIdx(0);
              setDropdownOpen(true);
            }}
            onKeyDown={handleBuyerKeyDown}
            placeholder="Type buyer name, city, or phone..."
            className="h-[44px] w-full rounded-[2px] border border-rule bg-sheet px-3 text-[16px] text-ink placeholder:text-muted/70 focus:border-cobalt focus:outline-none"
          />
          {dropdownOpen && filteredBuyers.length > 0 ? (
            <ul
              role="listbox"
              className="absolute left-0 right-0 top-[70px] z-20 max-h-56 overflow-y-auto border border-rule bg-sheet"
            >
              {filteredBuyers.map((b, idx) => (
                <li key={b.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectBuyer(b);
                    }}
                    className={`flex w-full items-baseline justify-between px-3 py-2.5 text-left text-[14px] ${
                      idx === highlightedIdx
                        ? "bg-cobalt text-white"
                        : "text-ink hover:bg-paper"
                    }`}
                  >
                    <span className="font-serif text-[17px] leading-tight">
                      {b.name}
                    </span>
                    <span
                      className={`text-[11px] ${
                        idx === highlightedIdx ? "text-white/80" : "text-muted"
                      }`}
                    >
                      {b.city ?? ""} · {b.default_credit_days}d
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {selectedBuyer ? (
            <p className="text-[12px] text-muted">
              Limit: {formatINRFromPaise(selectedBuyer.credit_limit_paise)} ·
              Default credit: {selectedBuyer.default_credit_days} days
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="bill-number" className="micro-label text-ink">
              Bill Number
            </label>
            <input
              ref={billNumberRef}
              id="bill-number"
              type="text"
              required
              value={billNumber}
              onChange={(e) => setBillNumber(e.target.value)}
              placeholder="e.g. SLT-2026-501"
              className="h-[44px] w-full rounded-[2px] border border-rule bg-sheet px-3 text-[16px] text-ink placeholder:text-muted/70 focus:border-cobalt focus:outline-none"
            />
          </div>
          <Field
            label="Bill Date"
            type="date"
            required
            value={billDate}
            onChange={(e) => setBillDate(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Amount (₹)"
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="e.g. 125000"
          />
          <Field
            label="Credit Days"
            type="number"
            min={0}
            max={365}
            required
            value={creditDays}
            onChange={(e) => setCreditDays(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Field
              label="Transport"
              value={transportName}
              onChange={(e) => setTransportName(e.target.value)}
              placeholder="e.g. VRL Logistics"
            />
          </div>
          <Field
            label="Bales"
            type="number"
            min={0}
            value={baleCount}
            onChange={(e) => setBaleCount(e.target.value)}
            placeholder="e.g. 4"
          />
        </div>

        <Field
          label="LR Number"
          value={lrNumber}
          onChange={(e) => setLrNumber(e.target.value)}
          placeholder="e.g. LR-88412"
        />

        {/* Pre-save warning block */}
        {warnings.length > 0 ? (
          <div
            role="alert"
            className="space-y-3 border border-alert bg-paper px-4 py-3 text-[13px]"
          >
            <p className="micro-label text-alert">Warning Before Saving</p>
            <ul className="space-y-1 text-alert">
              {warnings.map((w) => (
                <li key={w.code}>• {w.message}</li>
              ))}
            </ul>
            {projectedPaise !== null && selectedBuyer?.credit_limit_paise !== null ? (
              <p className="text-[12px] text-ink tabular-nums">
                Projected outstanding:{" "}
                <span className="font-medium">
                  {formatINRFromPaise(projectedPaise)}
                </span>{" "}
                / Limit:{" "}
                <span className="font-medium">
                  {formatINRFromPaise(selectedBuyer?.credit_limit_paise)}
                </span>
              </p>
            ) : null}

            {isOwner ? (
              <div className="space-y-2 border-t border-alert/40 pt-2">
                <label className="flex items-center gap-2 text-[13px] text-ink">
                  <input
                    type="checkbox"
                    checked={overrideChecked}
                    onChange={(e) => setOverrideChecked(e.target.checked)}
                    className="h-4 w-4 accent-cobalt"
                  />
                  Override warning as owner (logged to AuditLog)
                </label>
                {overrideChecked ? (
                  <Field
                    label="Override Reason"
                    required
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="e.g. Cheque received for previous bill"
                  />
                ) : null}
              </div>
            ) : (
              <p className="border-t border-alert/40 pt-2 text-[12px] font-medium text-alert">
                Munim cannot override this warning. Ask the owner to approve and save.
              </p>
            )}
          </div>
        ) : null}

        {error ? <p className="text-[13px] text-alert">{error}</p> : null}

        <div className="flex flex-col gap-2.5 pt-2 sm:flex-row">
          <Button
            type="submit"
            variant="primary"
            fullWidth
            disabled={submitting || (warnings.length > 0 && !isOwner)}
          >
            {submitting ? "Saving..." : "Save Bill"}
          </Button>
          <Button
            type="button"
            variant="outline"
            fullWidth
            disabled={submitting || (warnings.length > 0 && !isOwner)}
            onClick={() => submitBill(true)}
          >
            Save &amp; Add Next
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
