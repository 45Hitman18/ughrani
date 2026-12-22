"use client";

import { useEffect } from "react";

export interface ToastProps {
  open: boolean;
  message: string;
  tone?: "cobalt" | "alert";
  onClose: () => void;
  autoHideMs?: number;
}

export function Toast({
  open,
  message,
  tone = "cobalt",
  onClose,
  autoHideMs = 4000,
}: ToastProps) {
  useEffect(() => {
    if (!open || autoHideMs <= 0) return;
    const timer = window.setTimeout(onClose, autoHideMs);
    return () => window.clearTimeout(timer);
  }, [open, autoHideMs, onClose]);

  if (!open) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-5 right-5 z-50 flex max-w-sm items-center gap-3.5 rounded-full border border-rule bg-sheet px-5 py-3 shadow-[0_18px_40px_rgba(0,0,0,0.3)]"
    >
      <span
        aria-hidden="true"
        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
          tone === "alert" ? "bg-alert" : "bg-cobalt"
        }`}
      />
      <p className="text-[14px] text-ink">{message}</p>
      <button
        type="button"
        onClick={onClose}
        aria-label="Dismiss notification"
        className="micro-label shrink-0 text-muted hover:text-ink"
      >
        Dismiss
      </button>
    </div>
  );
}
