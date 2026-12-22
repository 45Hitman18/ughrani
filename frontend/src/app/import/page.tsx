"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Tabs } from "@/components/ui/Tabs";
import { Tag } from "@/components/ui/Tag";
import { Toast } from "@/components/ui/Toast";
import { TopBar } from "@/components/ui/TopBar";
import {
  getTallyTemplateUrl,
  importTallyCsv,
  TallyImportResult,
} from "@/lib/api";
import { formatINRFromPaise } from "@/lib/format";

export default function TallyImportPage() {
  const [dataset, setDataset] = useState<"bills" | "payments">("bills");
  const [file, setFile] = useState<File | null>(null);
  const [createMissingParties, setCreateMissingParties] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TallyImportResult | null>(null);
  const [toast, setToast] = useState<{
    message: string;
    tone: "cobalt" | "alert";
  } | null>(null);

  async function runImport(dryRun: boolean) {
    if (!file) {
      setToast({ message: "Select a CSV file first", tone: "alert" });
      return;
    }
    setBusy(true);
    try {
      const res = await importTallyCsv({
        dataset,
        dryRun,
        createMissingParties,
        file,
      });
      setResult(res);
      setToast({
        message: dryRun
          ? `Preview ready: ${res.imported_count} valid, ${res.skipped_count} skipped, ${res.error_count} errors`
          : `Imported ${res.imported_count} ${dataset} successfully`,
        tone: res.error_count > 0 ? "alert" : "cobalt",
      });
    } catch (err) {
      setToast({
        message: err instanceof Error ? err.message : "Import failed",
        tone: "alert",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--paper)] text-[var(--ink)]">
      <TopBar backHref="/bills" backLabel="Bills" rightLabel="Tally Import" />

      <main className="mx-auto w-full max-w-[1200px] px-4 py-8 sm:px-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--rule)] pb-5">
          <div>
            <p className="font-sans text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
              Work Alongside Tally
            </p>
            <h1 className="font-serif text-[clamp(32px,5vw,56px)] leading-none tracking-[-0.025em]">
              Tally CSV Import
            </h1>
          </div>
          <a
            href={getTallyTemplateUrl(dataset)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-11 items-center border border-[var(--cobalt)] px-4 text-sm font-medium text-[var(--cobalt)] hover:bg-[var(--cobalt)] hover:text-white transition-colors"
          >
            Download Sample CSV
          </a>
        </div>

        <Tabs
          items={[
            { id: "bills", label: "Sales / Bills CSV" },
            { id: "payments", label: "Receipts / Payments CSV" },
          ]}
          value={dataset}
          onChange={(id) => {
            setDataset(id as "bills" | "payments");
            setResult(null);
          }}
        />

        <div className="border border-[var(--rule)] bg-[var(--sheet)] p-5 space-y-4">
          <p className="text-sm text-[var(--muted)]">
            {dataset === "bills"
              ? "Auto-detects Bill No / Voucher No, Date, Party Name / Particulars, Amount / Gross Total, Credit Days, Broker, Transport, LR No, Bales. Duplicate bill numbers are skipped safely."
              : "Auto-detects Date, Party Name / Particulars, Amount / Credit, Katauti, Mode, Reference. Imported payments auto-allocate to oldest open bills first."}
          </p>

          <label className="block cursor-pointer border border-dashed border-[var(--rule)] bg-[var(--paper)] px-4 py-6 text-center text-sm">
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setResult(null);
              }}
            />
            {file ? (
              <span className="font-medium text-[var(--cobalt)]">
                Selected: {file.name} ({Math.max(1, Math.round(file.size / 1024))} KB)
              </span>
            ) : (
              <span className="text-[var(--muted)]">
                Tap to choose Tally CSV file (max 5 MB)
              </span>
            )}
          </label>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={createMissingParties}
              onChange={(e) => setCreateMissingParties(e.target.checked)}
              className="h-4 w-4 accent-[var(--cobalt)]"
            />
            Auto-create missing buyer parties found in the CSV
          </label>

          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={!file || busy}
              onClick={() => void runImport(true)}
            >
              {busy ? "Checking..." : "Preview (Dry Run)"}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!file || busy}
              onClick={() => void runImport(false)}
            >
              {busy ? "Importing..." : `Import ${dataset === "bills" ? "Bills" : "Payments"}`}
            </Button>
          </div>
        </div>

        {result ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="border border-[var(--rule)] bg-[var(--sheet)] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
                  Total Rows
                </p>
                <p className="mt-1 font-serif text-3xl tabular-nums">{result.total_rows}</p>
              </div>
              <div className="border border-[var(--rule)] bg-[var(--sheet)] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
                  {result.dry_run ? "Ready" : "Imported"}
                </p>
                <p className="mt-1 font-serif text-3xl tabular-nums text-[var(--cobalt)]">
                  {result.imported_count}
                </p>
              </div>
              <div className="border border-[var(--rule)] bg-[var(--sheet)] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
                  Skipped
                </p>
                <p className="mt-1 font-serif text-3xl tabular-nums">{result.skipped_count}</p>
              </div>
              <div className="border border-[var(--rule)] bg-[var(--sheet)] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
                  Errors
                </p>
                <p className="mt-1 font-serif text-3xl tabular-nums text-[var(--alert)]">
                  {result.error_count}
                </p>
              </div>
            </div>

            {result.created_parties.length > 0 && (
              <div className="border border-[var(--cobalt)] bg-[var(--sheet)] p-3 text-sm">
                <span className="font-medium">
                  {result.dry_run ? "Will auto-create parties: " : "Created parties: "}
                </span>
                {result.created_parties.join(", ")}
              </div>
            )}

            <div className="overflow-x-auto border border-[var(--rule)] bg-[var(--sheet)]">
              <table className="w-full text-left text-sm tabular-nums">
                <thead className="border-b border-[var(--rule)] text-[11px] font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
                  <tr>
                    <th className="px-3 py-2.5">Row</th>
                    <th className="px-3 py-2.5">Ref / Bill</th>
                    <th className="px-3 py-2.5">Party</th>
                    <th className="px-3 py-2.5 text-right">Amount</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Note</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((r) => (
                    <tr key={`${r.row}-${r.reference}`} className="border-b border-[var(--rule)]/30">
                      <td className="px-3 py-2">{r.row}</td>
                      <td className="px-3 py-2 font-medium">{r.reference || "—"}</td>
                      <td className="px-3 py-2">{r.party || "—"}</td>
                      <td className="px-3 py-2 text-right">
                        {r.amount_paise > 0 ? formatINRFromPaise(r.amount_paise) : "—"}
                      </td>
                      <td className="px-3 py-2">
                        <Tag
                          tone={
                            r.status === "error"
                              ? "alert"
                              : r.status === "imported" || r.status === "ready"
                                ? "cobalt"
                                : "muted"
                          }
                        >
                          {r.status}
                        </Tag>
                      </td>
                      <td className="px-3 py-2 text-xs text-[var(--muted)]">{r.reason || ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <EmptyState
            title="No CSV preview yet"
            description="Upload a Tally Sales or Receipt CSV and run Preview to check rows before importing."
          />
        )}
      </main>

      <Toast
        open={Boolean(toast)}
        message={toast?.message ?? ""}
        tone={toast?.tone ?? "cobalt"}
        onClose={() => setToast(null)}
      />
    </div>
  );
}
