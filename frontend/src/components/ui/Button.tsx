import type { ButtonHTMLAttributes } from "react";

export type ButtonVariant = "outline" | "primary";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  fullWidth?: boolean;
}

export function Button({
  variant = "outline",
  fullWidth = false,
  className = "",
  type = "button",
  ...props
}: ButtonProps) {
  const base =
    "inline-flex h-[44px] items-center justify-center rounded-full border px-5 text-[13.5px] font-medium tracking-[0.01em] transition-all duration-200 ease-editorial focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt disabled:cursor-not-allowed disabled:opacity-45";

  const styles =
    variant === "primary"
      ? "border-cobalt bg-cobalt text-[#15120F] hover:brightness-110"
      : "border-rule bg-transparent text-ink hover:border-cobalt hover:text-cobalt";

  return (
    <button
      type={type}
      className={`${base} ${styles} ${fullWidth ? "w-full" : ""} ${className}`}
      {...props}
    />
  );
}
