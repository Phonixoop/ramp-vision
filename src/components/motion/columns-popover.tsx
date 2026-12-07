/**
 * Column options popover: visibility and order in one panel.
 *
 * Ported from the user-rasa-info table in `performance-web`, generalized off its
 * zustand store: the caller passes every column with its label plus the current
 * `{ order, hidden }` state, and gets the next state back. Visibility is a
 * client preference, not a filter — nothing here touches the URL.
 *
 * Behaviour follows the original: checked columns are listed first in display
 * order, hidden ones follow below, and a row is dragged by its grip to move the
 * column. The order the panel reports is what the table renders (`columnOrder`),
 * so the popover and a header drag agree instead of keeping two orders. Columns
 * the table cannot hide (a positional row number, the person's name) are marked
 * `locked`: always checked, no drag handle.
 */
"use client";

import { useEffect, useRef, useState } from "react";
import { Reorder, useDragControls } from "motion/react";
import {
  CheckIcon,
  Columns3Icon,
  GripVerticalIcon,
  LockIcon,
} from "lucide-react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/shadcn/popover";
import type { ColumnPreferenceState } from "~/components/motion/use-column-preferences";
import { cn } from "~/lib/utils";

export type ColumnOption = {
  key: string;
  label: string;
  /** Always visible; the panel renders it checked and without a drag handle. */
  locked?: boolean;
};

/**
 * The panel's state depends on two independent lists, so it takes both:
 * `order` is the full arrangement *including* hidden columns (dragging a row
 * reorders it whether or not it is checked), and `visibleKeys` is what the table
 * renders. Giving the panel only the visible list would make the dragged
 * position of a hidden column unrepresentable.
 */
export type ColumnsPanelProps = {
  /** Every column the table can show, with its label. */
  columns: ColumnOption[];
  /** Full display order, hidden columns included. */
  order: string[];
  /** The subset currently shown, in order. */
  visibleKeys: string[];
  /** Full arrangement (hidden included) plus the hidden list. */
  onChange: (next: ColumnPreferenceState) => void;
  onReset: () => void;
  /** Shown beside the reset action; defaults to the full column count. */
  defaultCount?: number;
};

export type ColumnsPopoverProps = ColumnsPanelProps & {
  className?: string;
};

/** Shared across panel + popover so outside-click does not dismiss mid-drag. */
let columnsDragging = false;

/**
 * Panel list order, matching the original component: shown columns first in
 * their display order, then the hidden ones. A hidden column therefore parks at
 * the bottom and moves up to the end of the shown group when it is checked.
 */
function buildDisplayOrder(
  order: string[],
  visibleKeys: string[],
): string[] {
  const visibleSet = new Set(visibleKeys);
  return [
    ...order.filter((key) => visibleSet.has(key)),
    ...order.filter((key) => !visibleSet.has(key)),
  ];
}

type ColumnReorderItemProps = {
  option: ColumnOption;
  checked: boolean;
  onToggle: (checked: boolean) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
};

function ColumnReorderItem({
  option,
  checked,
  onToggle,
  onDragStart,
  onDragEnd,
}: ColumnReorderItemProps) {
  const controls = useDragControls();
  const locked = option.locked === true;

  return (
    <Reorder.Item
      as="div"
      value={option.key}
      // Dragging starts from the grip only: the checkbox area must stay a
      // click target, and a locked row has no grip at all.
      dragListener={false}
      dragControls={controls}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={cn(
        "relative flex w-full items-center gap-1.5 rounded-md border border-transparent px-1 py-1 text-start",
        "bg-fourth hover:border-secbuttn/30 hover:bg-fourth/80",
      )}
      whileDrag={{
        zIndex: 10,
        scale: 1.01,
        boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
      }}
    >
      {locked ? (
        <span
          aria-hidden
          title="این ستون همیشه نمایش داده می‌شود"
          className="text-primary/25 flex size-7 shrink-0 items-center justify-center"
        >
          <LockIcon className="size-3.5" />
        </span>
      ) : (
        <button
          type="button"
          aria-label={`جابه‌جایی ستون ${option.label}`}
          title="جابه‌جایی"
          onPointerDown={(event) => controls.start(event)}
          className={cn(
            "text-primary/35 hover:text-primary/70 flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md",
            "active:cursor-grabbing",
            "focus-visible:border-secbuttn/50 focus-visible:outline-none",
          )}
        >
          <GripVerticalIcon className="size-3.5" aria-hidden />
        </button>
      )}

      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={option.label}
        disabled={locked}
        onClick={() => onToggle(!checked)}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 transition-colors",
          "focus-visible:border-secbuttn/50 focus-visible:outline-none",
          locked && "cursor-default",
        )}
      >
        <span
          className={cn(
            "flex size-4 shrink-0 items-center justify-center rounded-[3px] border transition-colors",
            // `--primary` fill with `--secondary` ink inverts per theme (the
            // same pairing `motion/checkbox` uses). `--secbuttn` cannot be the
            // fill here: in this palette it is the panel's own `--fourth`
            // colour, so the box would vanish and the tick with it.
            checked
              ? "border-primary bg-primary text-secondary"
              : "border-primary/30 bg-transparent",
          )}
          aria-hidden
        >
          {checked ? <CheckIcon className="size-3" strokeWidth={3} /> : null}
        </span>
        <span className="text-primary min-w-0 flex-1 truncate text-[13px]">
          {option.label}
        </span>
      </button>
    </Reorder.Item>
  );
}

export function ColumnsPanel({
  columns,
  order,
  visibleKeys,
  onChange,
  onReset,
  defaultCount,
}: ColumnsPanelProps) {
  const byKey = new Map(columns.map((column) => [column.key, column]));
  const visibleSet = new Set(visibleKeys);
  const allKeys = columns.map((column) => column.key);
  const allKeysSignature = allKeys.join("\u0000");

  const [displayOrder, setDisplayOrder] = useState(() =>
    buildDisplayOrder(
      order.length > 0 ? order : allKeys,
      visibleKeys,
    ),
  );
  const isDraggingRef = useRef(false);
  const orderRef = useRef(displayOrder);
  orderRef.current = displayOrder;

  // Adopt external changes (a toggle elsewhere, a column appearing or
  // disappearing with the period) without fighting an in-flight drag.
  useEffect(() => {
    if (isDraggingRef.current) return;
    const external = buildDisplayOrder(
      order.length > 0 ? order : allKeys,
      visibleKeys,
    );
    setDisplayOrder((prev) =>
      prev.join("\u0000") === external.join("\u0000") ? prev : external,
    );
    // The key list is compared by content: callers rebuild these arrays.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, visibleKeys, allKeysSignature]);

  /**
   * Report the panel's arrangement. Only the visible half is authoritative
   * (that is the order the table renders); hidden columns keep their relative
   * order below it, exactly like the original panel.
   */
  function publish(nextDisplay: string[], nextVisibleSet: Set<string>) {
    const visible = nextDisplay.filter((key) => nextVisibleSet.has(key));
    const hidden = nextDisplay.filter((key) => !nextVisibleSet.has(key));
    const nextOrder = [...visible, ...hidden];
    if (
      nextOrder.join("\u0000") === order.join("\u0000") &&
      visible.join("\u0000") === visibleKeys.join("\u0000")
    ) {
      return;
    }
    onChange({ order: nextOrder, hidden });
  }

  function handleReorder(nextDisplay: string[]) {
    setDisplayOrder(nextDisplay);
  }

  function handleDragStart() {
    isDraggingRef.current = true;
    columnsDragging = true;
  }

  function handleDragEnd() {
    isDraggingRef.current = false;
    columnsDragging = false;
    publish(orderRef.current, visibleSet);
  }

  function toggleColumn(option: ColumnOption, checked: boolean) {
    if (option.locked) return;
    const nextVisible = new Set(visibleSet);
    if (checked) nextVisible.add(option.key);
    else nextVisible.delete(option.key);
    publish(displayOrder, nextVisible);
  }

  function showAll() {
    publish(displayOrder, new Set(displayOrder));
  }

  return (
    <div className="flex flex-col" dir="rtl">
      <div className="max-h-[320px] overflow-y-auto overflow-x-hidden px-1.5 py-1.5">
        <Reorder.Group
          as="div"
          axis="y"
          values={displayOrder}
          onReorder={handleReorder}
          className="flex flex-col gap-0.5"
        >
          {displayOrder.map((key) => {
            const option = byKey.get(key);
            if (!option) return null;
            return (
              <ColumnReorderItem
                key={option.key}
                option={option}
                checked={visibleSet.has(option.key)}
                onToggle={(nextChecked) => toggleColumn(option, nextChecked)}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
              />
            );
          })}
        </Reorder.Group>
      </div>

      <div className="border-border-color flex flex-col gap-0.5 border-t px-1.5 py-1.5">
        <button
          type="button"
          onClick={showAll}
          className="text-primary/70 hover:bg-fourth hover:text-primary w-full rounded-md px-2 py-1.5 text-start text-[13px] transition-colors"
        >
          نمایش همه ستون‌ها
        </button>
        <button
          type="button"
          onClick={onReset}
          className="text-primary/55 hover:bg-fourth hover:text-primary w-full rounded-md px-2 py-1.5 text-start text-[13px] transition-colors"
        >
          بازگردانی پیش‌فرض
          <span className="text-primary/35 ms-1 text-[11px]">
            ({defaultCount ?? columns.length})
          </span>
        </button>
      </div>
    </div>
  );
}

export function ColumnsPopover({
  columns,
  order,
  visibleKeys,
  onChange,
  onReset,
  defaultCount,
  className,
}: ColumnsPopoverProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            // Kept identical to the original component: a plain bordered
            // trigger with no count badge — the panel itself is the report.
            "border-border-color text-primary/70 hover:bg-primary/5 hover:text-primary inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs transition-colors",
            className,
          )}
        >
          <Columns3Icon className="size-3.5" />
          ستون‌ها
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        dir="rtl"
        className="border-border-color bg-fourth w-[280px] overflow-hidden rounded-xl p-0 shadow-2xl"
        onPointerDownOutside={(event) => {
          if (columnsDragging) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (columnsDragging) event.preventDefault();
        }}
      >
        <div className="border-border-color border-b px-3 py-2.5 text-right">
          <p className="text-primary text-sm font-medium">ستون‌های جدول</p>
          <p className="text-primary/40 text-[11px]">
            نمایش، مخفی کردن و ترتیب ستون‌ها
          </p>
        </div>
        <ColumnsPanel
          columns={columns}
          order={order}
          visibleKeys={visibleKeys}
          onChange={onChange}
          onReset={onReset}
          defaultCount={defaultCount}
        />
      </PopoverContent>
    </Popover>
  );
}
