import type { ReactNode } from "react";

export interface Column<T> {
  key: string;
  header: string;
  align?: "left" | "right";
  render: (row: T) => ReactNode;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  empty?: ReactNode;
  renderMobileRow?: (row: T) => ReactNode;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  empty,
  renderMobileRow,
}: DataTableProps<T>) {
  if (rows.length === 0 && empty) {
    return <>{empty}</>;
  }

  return (
    <div className="w-full overflow-hidden rounded-[14px] border border-rule bg-sheet">
      {/* Desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left tabular-nums">
          <thead>
            <tr className="border-b border-rule">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`micro-label whitespace-nowrap px-4 py-3 text-muted ${
                    col.align === "right" ? "text-right" : "text-left"
                  }`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const key = rowKey(row);
              return (
                <tr
                  key={key}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`border-b border-rule last:border-b-0 ${
                    onRowClick
                      ? "cursor-pointer transition-colors duration-150 ease-editorial hover:bg-paper"
                      : ""
                  }`}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-4 py-3.5 text-[14px] text-ink ${
                        col.align === "right" ? "text-right" : "text-left"
                      }`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile stacked rows */}
      <div className="divide-y divide-rule md:hidden">
        {rows.map((row) => {
          const key = rowKey(row);
          return (
            <div
              key={key}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={`px-3.5 py-2.5 tabular-nums ${
                renderMobileRow ? "" : "space-y-1.5"
              } ${onRowClick ? "cursor-pointer active:bg-paper" : ""}`}
            >
              {renderMobileRow
                ? renderMobileRow(row)
                : columns.map((col) => (
                    <div
                      key={col.key}
                      className="flex items-baseline justify-between gap-3"
                    >
                      <span className="micro-label shrink-0 text-muted">
                        {col.header}
                      </span>
                      <div className="min-w-0 text-right text-[13px] text-ink">
                        {col.render(row)}
                      </div>
                    </div>
                  ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
