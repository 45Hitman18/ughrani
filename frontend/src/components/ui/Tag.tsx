import type { ReactNode } from "react";

export type TagTone = "default" | "cobalt" | "alert" | "muted";

export interface TagProps {
  children: ReactNode;
  tone?: TagTone;
  className?: string;
}

export function Tag({ children, tone = "default", className = "" }: TagProps) {
  const toneClasses: Record<TagTone, string> = {
    default: "border-rule text-ink bg-paper/60",
    cobalt: "border-cobalt/50 text-cobalt bg-cobalt/10",
    alert: "border-alert/50 text-alert bg-alert/10",
    muted: "border-muted/40 text-muted bg-transparent",
  };

  return (
    <span
      className={`inline-flex h-[22px] items-center whitespace-nowrap rounded-full border px-2.5 font-sans text-[10px] font-semibold uppercase tracking-[0.12em] leading-none ${toneClasses[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
