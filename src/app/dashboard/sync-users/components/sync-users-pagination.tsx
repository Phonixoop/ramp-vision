/**
 * Pagination footer for the users-sync table.
 *
 * Same behaviour and RTL conventions as the depo page's footer: paging and page
 * size live in URL state and are applied server-side; nothing is sliced in the
 * browser. Copied rather than imported so the sync-users page does not depend on
 * the depo feature folder.
 */
"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

import { cn } from "~/lib/utils";

const num = new Intl.NumberFormat("fa-IR");
const MIDDLE_LIMIT = 5;

type Slot =
  | { type: "page"; page: number }
  | { type: "ellipsis"; target: number; key: string };

function pageSlots(
  page: number,
  pageCount: number,
  limit = MIDDLE_LIMIT,
): Slot[] {
  if (pageCount <= limit + 1) {
    return Array.from({ length: pageCount }, (_, index) => ({
      type: "page" as const,
      page: index + 1,
    }));
  }

  const windowSize = Math.max(3, limit);
  const half = Math.floor(windowSize / 2);
  let start = Math.max(2, page - half);
  const end = Math.min(pageCount - 1, start + windowSize - 1);
  start = Math.max(1, Math.min(start, end - windowSize + 1));

  const slots: Slot[] = [{ type: "page", page: 1 }];
  if (start > 2) {
    slots.push({ type: "ellipsis", target: start - 1, key: `s-${start}` });
  }
  for (let current = start; current <= end; current++) {
    if (current === 1 || current === pageCount) continue;
    slots.push({ type: "page", page: current });
  }
  if (end < pageCount - 1) {
    slots.push({ type: "ellipsis", target: end + 1, key: `e-${end}` });
  }
  slots.push({ type: "page", page: pageCount });
  return slots;
}

const NAV_BUTTON =
  "inline-flex h-7 w-7 items-center justify-center rounded-md border border-border-color/15 text-primary/60 transition-colors hover:bg-primary/5 hover:text-primary disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent";

const PAGE_BUTTON =
  "inline-flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-xs tabular-nums transition-colors";

export function SyncUsersPagination({
  page,
  pageSize,
  total,
  sizes = [25, 50, 100, 200, 500],
  loading = false,
  onPageChange,
  onPageSizeChange,
  className,
}: {
  page: number;
  pageSize: number;
  total: number;
  sizes?: number[];
  loading?: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  className?: string;
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, page), pageCount);
  const from = total === 0 ? 0 : (current - 1) * pageSize + 1;
  const to = total === 0 ? 0 : Math.min(current * pageSize, total);
  const slots = pageSlots(current, pageCount);

  const go = (next: number) => {
    const clamped = Math.min(Math.max(1, next), pageCount);
    if (clamped !== current) onPageChange(clamped);
  };

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 px-1 py-2 text-xs text-primary/60",
        loading && "opacity-60",
        className,
      )}
    >
      <p className="tabular-nums">
        <span className="text-primary/80">
          {num.format(from)} - {num.format(to)}
        </span>{" "}
        از <span className="text-primary/80">{num.format(total)}</span>
      </p>

      <div className="flex items-center gap-3">
        <label className="flex items-center gap-1.5">
          <span className="hidden text-primary/45 sm:inline">ردیف در صفحه</span>
          <select
            aria-label="تعداد ردیف در صفحه"
            value={pageSize}
            onChange={(event) =>
              onPageSizeChange(Number.parseInt(event.target.value, 10))
            }
            className="h-7 cursor-pointer rounded-md border border-border-color/15 bg-transparent px-1.5 text-xs text-primary/75 outline-none transition-colors hover:bg-primary/5 focus-visible:ring-1 focus-visible:ring-accent/40"
          >
            {sizes.map((size) => (
              <option
                key={size}
                value={size}
                className="bg-fourth text-primary"
              >
                {num.format(size)}
              </option>
            ))}
          </select>
        </label>

        <nav aria-label="صفحه‌بندی" className="flex items-center gap-1">
          <button
            type="button"
            aria-label="صفحه اول"
            className={cn(NAV_BUTTON, "hidden sm:inline-flex")}
            onClick={() => go(1)}
            disabled={current === 1}
          >
            <ChevronRightIcon className="h-3.5 w-3.5" />
            <ChevronRightIcon className="-ms-2 h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="صفحه قبل"
            className={NAV_BUTTON}
            onClick={() => go(current - 1)}
            disabled={current === 1}
          >
            <ChevronRightIcon className="h-3.5 w-3.5" />
          </button>

          <div className="flex items-center gap-0.5">
            {slots.map((slot) =>
              slot.type === "page" ? (
                <button
                  key={slot.page}
                  type="button"
                  aria-label={`صفحه ${num.format(slot.page)}`}
                  aria-current={slot.page === current ? "page" : undefined}
                  className={cn(
                    PAGE_BUTTON,
                    slot.page === current
                      ? "bg-primary text-secondary"
                      : "text-primary/65 hover:bg-primary/5 hover:text-primary",
                  )}
                  onClick={() => go(slot.page)}
                >
                  {num.format(slot.page)}
                </button>
              ) : (
                <button
                  key={slot.key}
                  type="button"
                  aria-label={`پرش به صفحه ${num.format(slot.target)}`}
                  className={cn(
                    PAGE_BUTTON,
                    "text-primary/35 hover:text-primary",
                  )}
                  onClick={() => go(slot.target)}
                >
                  …
                </button>
              ),
            )}
          </div>

          <button
            type="button"
            aria-label="صفحه بعد"
            className={NAV_BUTTON}
            onClick={() => go(current + 1)}
            disabled={current === pageCount}
          >
            <ChevronLeftIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="صفحه آخر"
            className={cn(NAV_BUTTON, "hidden sm:inline-flex")}
            onClick={() => go(pageCount)}
            disabled={current === pageCount}
          >
            <ChevronLeftIcon className="-me-2 h-3.5 w-3.5" />
            <ChevronLeftIcon className="h-3.5 w-3.5" />
          </button>
        </nav>
      </div>
    </div>
  );
}
