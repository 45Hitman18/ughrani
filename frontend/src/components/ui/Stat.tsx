export interface StatProps {
  label: string;
  value: string;
  note?: string;
  tone?: "default" | "cobalt" | "alert";
  className?: string;
}

export function Stat({
  label,
  value,
  note,
  tone = "default",
  className = "",
}: StatProps) {
  const valueTone =
    tone === "alert"
      ? "text-alert"
      : tone === "cobalt"
        ? "text-cobalt"
        : "text-ink";

  return (
    <div className={`rounded-[12px] sm:rounded-[14px] border border-rule bg-sheet px-3.5 py-2.5 sm:px-5 sm:py-4 ${className}`}>
      <p className="micro-label text-muted">{label}</p>
      <p
        className={`mt-1.5 sm:mt-2 font-sans text-[clamp(18px,5vw,36px)] font-medium leading-none tracking-[-0.025em] tabular-nums ${valueTone}`}
      >
        {value}
      </p>
      {note ? <p className="mt-1 sm:mt-2 text-[11px] sm:text-[12px] text-muted">{note}</p> : null}
    </div>
  );
}
