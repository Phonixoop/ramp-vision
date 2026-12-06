/**
 * Pure width math for the table's "fit to content" mode.
 *
 * Kept out of the component so it can be reasoned about (and tested) without a
 * DOM: the only browser-dependent part is measuring a string, which is passed
 * in as `measureText`.
 *
 * A fitted column must pay for the chrome the table paints next to the text:
 * every cell has `px-3`, a reorderable header adds a `w-5` grip, and a sortable
 * header adds the chevron plus the `gap-1` before it.
 */

export const FIT_CELL_PADDING_PX = 24;
export const FIT_REORDER_GRIP_PX = 20;
export const FIT_SORT_CHEVRON_PX = 16;
/** Rounding/antialiasing headroom so fitted text never ends in an ellipsis. */
export const FIT_SLACK_PX = 6;

export type FitInput = {
  /** Widest single cell value, in px. */
  widestCell: number;
  /** Widest header label, in px. */
  widestHeader: number;
  sortable: boolean;
  reorderable: boolean;
  minColumnWidth: number;
};

/** The column width needed to show the widest cell and the header in full. */
export function fittedColumnWidth({
  widestCell,
  widestHeader,
  sortable,
  reorderable,
  minColumnWidth,
}: FitInput): number {
  const headerChrome =
    FIT_CELL_PADDING_PX +
    (reorderable ? FIT_REORDER_GRIP_PX : 0) +
    (sortable ? FIT_SORT_CHEVRON_PX : 0);

  const needed = Math.max(
    widestCell > 0 ? widestCell + FIT_CELL_PADDING_PX : 0,
    widestHeader > 0 ? widestHeader + headerChrome : 0,
  );

  return Math.max(minColumnWidth, Math.ceil(needed + FIT_SLACK_PX));
}
