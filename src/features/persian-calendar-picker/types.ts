// Calendar tab types
export type CalendarTab = "daily" | "weekly" | "monthly";

/**
 * How a monthly selection maps to a date range:
 * - `full`: first day through last day of each selected month.
 * - `16to15`: 16th of each selected month through the 15th of the next month.
 */
export type MonthlyRangeMode = "full" | "16to15";
