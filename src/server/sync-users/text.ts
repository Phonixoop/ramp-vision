/**
 * Persian text normalization ported from the desktop app
 * (`PersianTextNormalizer` + `Tools.ReplaceArabicAndMore` in FileScarpper).
 *
 * The merge rules depend on these exact transforms: role-map lookup keys are
 * built by dropping zero-width characters and spaces while folding Arabic
 * letter variants, and display values keep single spaces but fold the same
 * letters.
 */

const ZERO_WIDTH = new Set([
  "\u200b",
  "\u200c",
  "\u200d",
  "\u200e",
  "\u200f",
  "\ufeff",
]);

const ARABIC_DIACRITICS_START = 0x064b;
const ARABIC_DIACRITICS_END = 0x0652;
const SUPERSCRIPT_ALEF = 0x0670;

function isIgnorableFormattingCodePoint(codePoint: number): boolean {
  return (
    (codePoint >= 0x200b && codePoint <= 0x200f) ||
    codePoint === 0xfeff ||
    (codePoint >= ARABIC_DIACRITICS_START &&
      codePoint <= ARABIC_DIACRITICS_END) ||
    codePoint === SUPERSCRIPT_ALEF
  );
}

function foldLetter(ch: string): string {
  switch (ch) {
    case "ي":
      return "ی";
    case "ك":
      return "ک";
    case "أ":
    case "إ":
    case "آ":
      return "ا";
    default:
      return ch;
  }
}

/**
 * Canonical comparison form: folds Arabic variants, drops zero-width marks and
 * diacritics, collapses whitespace to single spaces.
 */
export function normalizePersianTextForCompare(
  value: string | null | undefined,
): string {
  if (!value || !value.trim()) return "";

  let out = "";
  let pendingSpace = false;

  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (isIgnorableFormattingCodePoint(code)) continue;

    if (/\s/u.test(ch)) {
      pendingSpace = out.length > 0;
      continue;
    }

    if (pendingSpace) {
      out += " ";
      pendingSpace = false;
    }

    if (ch === "ء") continue;
    out += foldLetter(ch);
  }

  return out;
}

/** Comparison form with every space removed (desktop `CompactPersianText`). */
export function compactPersianText(value: string | null | undefined): string {
  return normalizePersianTextForCompare(value).replace(/ /gu, "");
}

/** Persian/Arabic digits → Latin digits. */
export function toEnglishDigits(value: string | null | undefined): string {
  if (!value) return "";

  const map: Record<string, string> = {
    "۰": "0",
    "۱": "1",
    "۲": "2",
    "۳": "3",
    "۴": "4",
    "۵": "5",
    "۶": "6",
    "۷": "7",
    "۸": "8",
    "۹": "9",
    "٠": "0",
    "١": "1",
    "٢": "2",
    "٣": "3",
    "٤": "4",
    "٥": "5",
    "٦": "6",
    "٧": "7",
    "٨": "8",
    "٩": "9",
  };

  let out = "";
  for (const ch of value) out += map[ch] ?? ch;
  return out;
}

/**
 * Normalizes an Iranian national ID to a 10-digit Latin string, padding short
 * values and keeping the last ten digits of long ones. Returns null when no
 * digit is present.
 */
export function tryNormalizeNationalCode(
  value: string | null | undefined,
): string | null {
  if (!value || !value.trim()) return null;

  const digits = toEnglishDigits(value).replace(/\D/gu, "");
  if (digits.length === 0) return null;

  if (digits.length < 10) return digits.padStart(10, "0");
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

/**
 * Display normalization used by the desktop `Tools.ReplaceArabicAndMore`:
 * ي→ی، ك→ک، آ→ا and whitespace collapsed. Keeps ZWNJ and diacritics.
 */
export function replaceArabicAndMore(value: string | null | undefined): string {
  if (!value || !value.trim()) return "";

  return value
    .replace(/ي/gu, "ی")
    .replace(/ك/gu, "ک")
    .replace(/آ/gu, "ا")
    .trim()
    .replace(/\s+/gu, " ");
}

/**
 * Display-letters normalization used by `RoleNameMapper`: drops zero-width
 * characters, folds letters and collapses whitespace (keeps visible spaces).
 */
export function normalizeDisplayLetters(
  value: string | null | undefined,
): string {
  if (!value || !value.trim()) return "";

  let out = "";
  let pendingSpace = false;

  for (const ch of value.trim()) {
    if (ZERO_WIDTH.has(ch)) continue;

    if (/\s/u.test(ch)) {
      pendingSpace = out.length > 0;
      continue;
    }

    if (pendingSpace) {
      out += " ";
      pendingSpace = false;
    }
    out += foldLetter(ch);
  }

  return out;
}

/**
 * Role-map key: letters folded, zero-width characters and *all* spaces
 * removed, exactly like `RoleNameMapper.BuildKey`.
 */
export function roleKey(value: string | null | undefined): string {
  if (!value || !value.trim()) return "";

  let out = "";
  for (const ch of value) {
    if (ZERO_WIDTH.has(ch)) continue;
    if (/\s/u.test(ch)) continue;
    out += foldLetter(ch);
  }
  return out;
}

/** `contains(normalize(a), normalize(b))` with every space removed. */
export function containsNormalized(
  haystack: string | null | undefined,
  needle: string | null | undefined,
): boolean {
  const compactNeedle = compactPersianText(needle);
  if (!compactNeedle) return false;
  return compactPersianText(haystack).includes(compactNeedle);
}

const PARENTHETICAL = /\s*[(（][^)）]*[)）]/gu;

/** Remove `(city)` / `（city）` suffixes, as `RoleNameMapper.StripParenthetical`. */
export function stripParenthetical(value: string | null | undefined): string {
  if (!value || !value.trim()) return "";
  return value.replace(PARENTHETICAL, " ").trim();
}

/** Trim and blank out the sentinel strings the DB uses for missing values. */
export function normalizeDbText(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value).trim();
  if (text.length === 0 || /^null$/iu.test(text) || text === "-" || text === "_") {
    return "";
  }
  return replaceArabicAndMore(text);
}

/** Preserve leading zeros: strings stay as-is, numbers become decimal text. */
export function stringifyPreservingZeros(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number" && Number.isFinite(value)) {
    return Number.isInteger(value) ? value.toFixed(0) : String(value);
  }
  return String(value).trim();
}
