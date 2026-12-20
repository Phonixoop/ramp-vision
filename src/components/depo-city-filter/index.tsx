"use client";

/**
 * Tehran split sub-filter shared by the v1 and v2 depo pages.
 *
 * Both pages present Tehran as a single «تهران» option in the city list. Once
 * Tehran is selected, this row lets the user narrow it to one or more of the
 * stored splits (`Direct`, `InDirect`, `Jobran`, `Not Jobran`). No chips
 * selected means "all Tehran" — that is why the component renders a short hint
 * instead of an empty row.
 */
import { cn } from "~/lib/utils";
import {
  DEPO_TEHRAN_SUB_CITY_LABELS,
  type DepoTehranSubCity,
} from "~/utils/depo-cities";

export function DepoTehranSubFilter({
  availableSubCities,
  selectedSubCities,
  onToggle,
  className,
}: {
  /** Splits actually present in the available data/permitted cities. */
  availableSubCities: readonly DepoTehranSubCity[];
  selectedSubCities: readonly DepoTehranSubCity[];
  onToggle: (subCity: DepoTehranSubCity) => void;
  className?: string;
}) {
  if (!availableSubCities.length) return null;

  return (
    <div
      dir="rtl"
      className={cn(
        "flex flex-wrap items-center justify-end gap-1.5 text-[11px]",
        className,
      )}
    >
      <span className="whitespace-nowrap text-primary/50">زیرمجموعه تهران:</span>
      {availableSubCities.map((subCity) => {
        const isSelected = selectedSubCities.includes(subCity);
        return (
          <button
            key={subCity}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onToggle(subCity)}
            className={cn(
              "rounded-full border px-2 py-0.5 text-[11px] transition-colors",
              isSelected
                ? "border-accent bg-accent/15 text-accent"
                : "border-border-color/20 text-primary/65 hover:bg-primary/5 hover:text-primary",
            )}
          >
            {DEPO_TEHRAN_SUB_CITY_LABELS[subCity]}
          </button>
        );
      })}
    </div>
  );
}
