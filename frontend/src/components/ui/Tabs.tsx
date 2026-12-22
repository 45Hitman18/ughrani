"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface TabItem {
  id: string;
  label: string;
  count?: number;
}

export interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
}

export function Tabs({
  items,
  value,
  onChange,
  ariaLabel = "Sections",
}: TabsProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });

  const measure = useCallback(() => {
    const activeEl = buttonRefs.current[value];
    const containerEl = containerRef.current;
    if (!activeEl || !containerEl) return;

    const cRect = containerEl.getBoundingClientRect();
    const aRect = activeEl.getBoundingClientRect();
    setIndicator({
      left: aRect.left - cRect.left + containerEl.scrollLeft,
      width: aRect.width,
    });
  }, [value]);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure, items]);

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className="relative inline-flex max-w-full overflow-x-auto rounded-full border border-rule bg-sheet p-1"
    >
      <span
        aria-hidden="true"
        className="tab-indicator pointer-events-none absolute bottom-1 left-0 top-1 rounded-full bg-cobalt transition-[transform,width] duration-300 ease-editorial"
        style={{
          transform: `translateX(${indicator.left}px)`,
          width: `${indicator.width}px`,
        }}
      />
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            ref={(el) => {
              buttonRefs.current[item.id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`relative z-10 inline-flex h-[32px] shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[10px] font-semibold uppercase tracking-[0.06em] transition-colors duration-200 ease-editorial sm:h-[36px] sm:gap-2 sm:px-4 sm:text-[11px] sm:tracking-[0.09em] ${
              active ? "text-[#15120F]" : "text-ink hover:text-cobalt"
            }`}
          >
            <span>{item.label}</span>
            {item.count !== undefined ? (
              <span
                className={`tabular-nums ${
                  active ? "text-[#15120F]/75" : "text-muted"
                }`}
              >
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
