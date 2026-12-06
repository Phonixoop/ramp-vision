/**
 * Columns menu for the users-sync table.
 *
 * Same behaviour as the depo page's menu (per-session visibility, locked
 * columns, "show all"), because the beui Table has no visibility UI of its own.
 */
"use client";

import { CheckIcon, ColumnsIcon } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/shadcn/dropdown-menu";
import { cn } from "~/lib/utils";

export function SyncUsersColumnsMenu({
  options,
  hidden,
  onToggle,
  onReset,
  className,
}: {
  options: Array<{ key: string; header: string; locked?: boolean }>;
  hidden: string[];
  onToggle: (key: string) => void;
  onReset: () => void;
  className?: string;
}) {
  const hiddenSet = new Set(hidden);
  const hiddenCount = options.filter(
    (option) => !option.locked && hiddenSet.has(option.key),
  ).length;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "inline-flex h-7 items-center gap-1.5 rounded-md border border-border-color/15 px-2 text-xs text-primary/65 transition-colors data-[state=open]:bg-primary/5 data-[state=open]:text-primary hover:bg-primary/5 hover:text-primary",
          className,
        )}
      >
        <ColumnsIcon className="h-3.5 w-3.5" />
        ستون‌ها
        {hiddenCount > 0 ? (
          <span className="rounded-full bg-primary/10 px-1.5 text-[10px] tabular-nums text-primary/70">
            {hiddenCount.toLocaleString("fa-IR")}
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-56 border border-border-color/15"
      >
        <DropdownMenuLabel className="px-2 py-1.5 text-[11px] font-normal text-primary/45">
          نمایش ستون‌ها
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="bg-border-color/10" />
        {options.map((option) => {
          const visible = option.locked || !hiddenSet.has(option.key);
          return (
            <DropdownMenuItem
              key={option.key}
              onSelect={(event) => event.preventDefault()}
              disabled={option.locked}
              onClick={() => onToggle(option.key)}
              className={cn(
                "gap-2 text-xs",
                visible ? "text-primary/85" : "text-primary/35",
                option.locked && "cursor-default opacity-60",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-3.5 shrink-0 items-center justify-center",
                  visible ? "text-accent" : "text-transparent",
                )}
              >
                <CheckIcon className="size-3.5" />
              </span>
              <span className="truncate">{option.header}</span>
            </DropdownMenuItem>
          );
        })}
        {hiddenCount > 0 ? (
          <>
            <DropdownMenuSeparator className="bg-border-color/10" />
            <button
              type="button"
              onClick={onReset}
              className="w-full rounded-sm px-2 py-1.5 text-start text-xs text-primary/55 transition-colors hover:bg-primary/5 hover:text-primary"
            >
              نمایش همه ستون‌ها
            </button>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
