import * as React from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/empty-state";

export interface TableColumn<T> {
  key: string;
  header: string;
  sortable?: boolean;
  align?: "left" | "right";
  render: (row: T) => React.ReactNode;
  className?: string;
}

export interface SortState {
  key: string;
  direction: "asc" | "desc";
}

export interface PaginationProps {
  page: number;
  perPage: number;
  total: number;
  onPageChange: (page: number) => void;
  itemLabel?: string;
}

export interface DataTableProps<T> {
  columns: TableColumn<T>[];
  data: T[];
  rowKey: (row: T) => string | number;
  sort?: SortState | null;
  onSortChange?: (sort: SortState) => void;
  pagination?: PaginationProps;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  dense?: boolean;
  className?: string;
}

export function DataTable<T>({
  columns,
  data,
  rowKey,
  sort,
  onSortChange,
  pagination,
  emptyTitle = "No records found",
  emptyDescription = "Try adjusting your search or filter criteria.",
  emptyAction,
  dense = false,
  className,
}: DataTableProps<T>) {
  const handleSort = (key: string) => {
    if (!onSortChange) return;
    if (sort && sort.key === key) {
      onSortChange({ key, direction: sort.direction === "asc" ? "desc" : "asc" });
    } else {
      onSortChange({ key, direction: "asc" });
    }
  };

  const cellPad = dense ? "px-lg py-sm" : "px-lg py-md";

  const lastPage = pagination ? Math.max(1, Math.ceil(pagination.total / pagination.perPage)) : 1;
  const startItem = pagination && pagination.total > 0 ? (pagination.page - 1) * pagination.perPage + 1 : 0;
  const endItem = pagination ? Math.min(pagination.page * pagination.perPage, pagination.total) : 0;

  return (
    <div className={cn("flex flex-col gap-lg", className)}>
      <div className="overflow-x-auto rounded border border-border bg-surface">
        {data.length === 0 ? (
          <EmptyState
            title={emptyTitle}
            description={emptyDescription}
            action={emptyAction}
            className="border-0"
          />
        ) : (
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border bg-surface-subtle">
                {columns.map((col) => {
                  const isSorted = sort?.key === col.key;
                  return (
                    <th
                      key={col.key}
                      scope="col"
                      className={cn(
                        "px-lg py-md font-label text-label-sm uppercase tracking-wide text-text-secondary",
                        col.align === "right" && "text-right",
                        col.className
                      )}
                    >
                      {col.sortable && onSortChange ? (
                        <button
                          type="button"
                          onClick={() => handleSort(col.key)}
                          className={cn(
                            "inline-flex items-center gap-xs uppercase tracking-wide text-text-secondary hover:text-text-primary focus-visible:outline-none focus-visible:underline",
                            col.align === "right" && "flex-row-reverse"
                          )}
                        >
                          <span>{col.header}</span>
                          {isSorted ? (
                            sort.direction === "asc" ? (
                              <ArrowUp className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} aria-hidden="true" />
                            ) : (
                              <ArrowDown className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} aria-hidden="true" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3.5 w-3.5 text-text-muted" strokeWidth={1.75} aria-hidden="true" />
                          )}
                        </button>
                      ) : (
                        col.header
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.map((row) => (
                <tr
                  key={rowKey(row)}
                  className="transition-colors duration-state-change ease-state-change hover:bg-background"
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={cn(
                        cellPad,
                        col.align === "right" && "text-right",
                        col.className
                      )}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {pagination && pagination.total > 0 ? (
        <nav
          aria-label="Pagination"
          className="flex flex-col justify-between gap-md sm:flex-row sm:items-center"
        >
          <span className="font-body text-body-md text-text-secondary tabular-nums">
            Showing {startItem}–{endItem} of {pagination.total} {pagination.itemLabel ?? "records"}
          </span>
          <div className="flex items-center gap-xs">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => pagination.onPageChange(pagination.page - 1)}
              className="inline-flex h-10 items-center gap-xs rounded border border-border bg-surface px-md font-label text-label-sm text-text-primary hover:bg-surface-subtle disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-text-secondary"
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Previous</span>
            </button>
            {Array.from({ length: Math.min(lastPage, 5) }, (_, idx) => {
              const pageNum = idx + 1;
              const isCurrent = pageNum === pagination.page;
              return (
                <button
                  key={pageNum}
                  type="button"
                  aria-current={isCurrent ? "page" : undefined}
                  onClick={() => pagination.onPageChange(pageNum)}
                  className={cn(
                    "inline-flex h-10 w-10 items-center justify-center rounded font-label text-label-sm tabular-nums",
                    isCurrent
                      ? "bg-primary text-on-primary"
                      : "border border-border bg-surface text-text-primary hover:bg-surface-subtle"
                  )}
                >
                  {pageNum}
                </button>
              );
            })}
            <button
              type="button"
              disabled={pagination.page >= lastPage}
              onClick={() => pagination.onPageChange(pagination.page + 1)}
              className="inline-flex h-10 items-center gap-xs rounded border border-border bg-surface px-md font-label text-label-sm text-text-primary hover:bg-surface-subtle disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-text-secondary"
            >
              <span>Next</span>
              <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </nav>
      ) : null}
    </div>
  );
}
