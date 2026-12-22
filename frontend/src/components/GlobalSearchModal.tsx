"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { globalSearch, type GlobalSearchResults } from "@/lib/api";
import { formatINRFromPaise } from "@/lib/format";

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

export function GlobalSearchModal({ open, onClose }: GlobalSearchModalProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GlobalSearchResults | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 20);
    } else {
      setQuery("");
      setResults(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await globalSearch(trimmed);
        setResults(res);
      } catch {
        setResults(null);
      } finally {
        setLoading(false);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open, query]);

  if (!open) return null;

  function go(href: string) {
    onClose();
    router.push(href);
  }

  const totalHits =
    (results?.parties.length ?? 0) +
    (results?.bills.length ?? 0) +
    (results?.cheques.length ?? 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 px-4 pt-20 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global quick search"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl overflow-hidden rounded-[14px] border border-rule bg-sheet text-ink shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-rule px-4 py-3">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="shrink-0 text-muted"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search party, bill #, LR #, or cheque #..."
            className="w-full bg-transparent text-[16px] text-ink outline-none placeholder:text-muted"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-rule px-2 py-0.5 text-[11px] font-medium text-muted hover:text-ink"
          >
            ESC
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {!query.trim() ? (
            <p className="px-3 py-6 text-center text-[13px] text-muted">
              Type a firm name, bill number, LR number, or cheque number.
            </p>
          ) : loading ? (
            <p className="px-3 py-6 text-center text-[13px] text-muted">
              Searching...
            </p>
          ) : results && totalHits === 0 ? (
            <p className="px-3 py-6 text-center text-[13px] text-muted">
              No matches for &ldquo;{query}&rdquo;.
            </p>
          ) : results ? (
            <div className="space-y-3 p-1">
              {results.parties.length > 0 && (
                <div>
                  <p className="micro-label px-2 pb-1 text-muted">Parties</p>
                  {results.parties.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => go(`/parties/${p.id}`)}
                      className="flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-left text-[14px] hover:bg-paper"
                    >
                      <span>
                        <span className="font-medium text-ink">{p.name}</span>
                        {p.city ? (
                          <span className="ml-2 text-[12px] text-muted">{p.city}</span>
                        ) : null}
                      </span>
                      <span className="text-[11px] uppercase tracking-[0.08em] text-cobalt">
                        Open →
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {results.bills.length > 0 && (
                <div>
                  <p className="micro-label px-2 pb-1 text-muted">Bills &amp; LR</p>
                  {results.bills.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => go("/bills")}
                      className="flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-left text-[14px] hover:bg-paper"
                    >
                      <span>
                        <span className="font-medium text-ink">{b.bill_number}</span>
                        <span className="ml-2 text-[12px] text-muted">
                          {b.buyer_name}
                          {b.lr_number ? ` · LR ${b.lr_number}` : ""}
                        </span>
                      </span>
                      <span className="tabular-nums text-[13px] text-ink">
                        {formatINRFromPaise(b.amount_paise)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {results.cheques.length > 0 && (
                <div>
                  <p className="micro-label px-2 pb-1 text-muted">Cheques</p>
                  {results.cheques.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => go("/cheques")}
                      className="flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-left text-[14px] hover:bg-paper"
                    >
                      <span>
                        <span className="font-medium text-ink">#{c.cheque_number}</span>
                        <span className="ml-2 text-[12px] text-muted">
                          {c.buyer_name} · {c.bank_name}
                        </span>
                      </span>
                      <span className="tabular-nums text-[13px] text-ink">
                        {formatINRFromPaise(c.amount_paise)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
