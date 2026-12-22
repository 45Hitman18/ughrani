"use client";

import { useEffect, type ReactNode } from "react";

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
}: DrawerProps) {
  useEffect(() => {
    if (!open) return;

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <div
      className={`fixed inset-0 z-40 flex justify-end ${
        open ? "pointer-events-auto" : "pointer-events-none"
      }`}
      aria-hidden={!open}
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close drawer"
        onClick={onClose}
        className={`fixed inset-0 bg-ink/25 transition-opacity duration-300 ease-editorial ${
          open ? "opacity-100" : "opacity-0"
        }`}
      />

      {/* Panel */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-open={open ? "true" : "false"}
        className="drawer-panel relative z-10 flex h-full w-full max-w-[460px] flex-col border-l border-rule bg-sheet shadow-[0_30px_80px_rgba(0,0,0,0.35)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-rule px-6 py-5">
          <div>
            {subtitle ? (
              <p className="micro-label mb-1.5 text-muted">{subtitle}</p>
            ) : null}
            <h2 className="font-serif text-[28px] font-normal leading-tight tracking-[-0.02em] text-ink">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-[36px] shrink-0 items-center justify-center rounded-[2px] border border-rule px-3 micro-label text-ink transition-colors duration-150 ease-editorial hover:border-cobalt hover:text-cobalt"
          >
            Close
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>

        {footer ? (
          <div className="border-t border-rule px-6 py-4">{footer}</div>
        ) : null}
      </aside>
    </div>
  );
}
