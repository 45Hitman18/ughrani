import { useId, type InputHTMLAttributes } from "react";

export interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
}

export function Field({
  label,
  hint,
  error,
  id,
  className = "",
  ...props
}: FieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="micro-label text-ink">
        {label}
      </label>
      <input
        id={inputId}
        className={`h-[44px] w-full rounded-[10px] border bg-sheet px-3.5 text-[16px] text-ink placeholder:text-muted/70 transition-colors duration-150 ease-editorial focus:border-cobalt focus:outline-none ${
          error ? "border-alert" : "border-rule"
        } ${className}`}
        aria-invalid={error ? true : undefined}
        {...props}
      />
      {error ? (
        <p className="text-[12px] text-alert">{error}</p>
      ) : hint ? (
        <p className="text-[12px] text-muted">{hint}</p>
      ) : null}
    </div>
  );
}
