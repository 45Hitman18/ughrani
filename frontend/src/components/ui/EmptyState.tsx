import type { ReactNode } from "react";

export interface EmptyStateProps {
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[14px] border border-rule bg-sheet px-6 py-12 text-center">
      <h3 className="font-sans text-[22px] font-medium leading-tight tracking-[-0.02em] text-ink">
        {title}
      </h3>
      <p className="mt-2 max-w-sm text-[14px] text-muted">{description}</p>
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
