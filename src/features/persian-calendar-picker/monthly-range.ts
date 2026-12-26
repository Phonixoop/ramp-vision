import moment from "jalali-moment";
import { MONTH_NAMES_FA, toPersianDigits } from "~/utils/date-utils";

export type MonthlyRangePart = {
  dayMonth: string;
  year: string;
};

export type MonthlySixteenthRange = {
  start: MonthlyRangePart;
  end: MonthlyRangePart;
  yearsDiffer: boolean;
};

/** e.g. `1404/08/01` → `۱۶ آبان` / `۱۵ آذر` with their years. */
export function getMonthlySixteenthRangeParts(
  selectedDate: string,
): MonthlySixteenthRange | null {
  const base = moment(selectedDate, "jYYYY/jMM/jDD").locale("fa");
  if (!base.isValid()) return null;

  const monthStart = base.clone().startOf("jMonth");
  const start = monthStart.clone().add(15, "days");
  const end = monthStart.clone().add(1, "jMonth").add(14, "days");

  const formatPart = (date: moment.Moment): MonthlyRangePart => {
    const [year, month, day] = date.format("jYYYY/jMM/jDD").split("/");
    const monthName = MONTH_NAMES_FA[Number(month) - 1] ?? month;
    return {
      dayMonth: `${toPersianDigits(String(Number(day)))} ${monthName}`,
      year: toPersianDigits(year ?? ""),
    };
  };

  const startPart = formatPart(start);
  const endPart = formatPart(end);

  return {
    start: startPart,
    end: endPart,
    yearsDiffer: startPart.year !== endPart.year,
  };
}

/** e.g. `1404/08/01` → `۱۶ آبان تا ۱۵ آذر ۱۴۰۴`. */
export function formatMonthlySixteenthRange(
  selectedDate: string,
): string | null {
  const parts = getMonthlySixteenthRangeParts(selectedDate);
  if (!parts) return null;

  return parts.yearsDiffer
    ? `${parts.start.dayMonth} ${parts.start.year} تا ${parts.end.dayMonth} ${parts.end.year}`
    : `${parts.start.dayMonth} تا ${parts.end.dayMonth} ${parts.end.year}`;
}
