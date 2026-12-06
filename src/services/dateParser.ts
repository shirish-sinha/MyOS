/**
 * Canonical date parsing utilities for My Life OS — Phase 6.3.3.4 / Stage 7.1
 *
 * Design guarantees:
 * - ISO date-only strings (YYYY-MM-DD) are always parsed as LOCAL calendar dates,
 *   never as UTC midnight, so they behave correctly in all timezones.
 * - Calendar components are validated after construction to catch impossible dates
 *   such as 2026-02-30 that JavaScript would otherwise silently normalise forward.
 * - ISO datetime strings with an explicit offset (Z / +HH:MM / -HH:MM) preserve
 *   that offset; those without an offset are treated as local time.
 * - Relative keywords (today / tomorrow / yesterday) resolve to local calendar days.
 * - Natural-language or partial date strings (e.g. "19th Nov", "next Friday") are
 *   classified as ambiguous and NEVER produce a confirmed deadline.
 * - Day boundaries use the HALF-OPEN interval [localMidnight, nextLocalMidnight).
 * - The original input string is never mutated.
 * - Invalid or empty inputs return null / { kind: 'missing' } safely.
 */

// ---------------------------------------------------------------------------
// Public discriminated-union type
// ---------------------------------------------------------------------------

export type ParsedDate =
  | { kind: 'exact';     date: Date }
  | { kind: 'ambiguous'; raw: string; tentative?: Date }
  | { kind: 'missing' };

// ---------------------------------------------------------------------------
// Local calendar-day boundary helpers
// ---------------------------------------------------------------------------

/**
 * Returns a Date representing 00:00:00.000 on the same local calendar day as
 * the supplied date.  Uses the LOCAL Date constructor — never UTC arithmetic.
 */
export function localMidnight(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * Returns a Date representing 00:00:00.000 on the LOCAL calendar day that
 * immediately follows the supplied date.
 */
export function localMidnightNext(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
}

// ---------------------------------------------------------------------------
// Low-level parsers
// ---------------------------------------------------------------------------

/**
 * Parses a strict ISO date-only string "YYYY-MM-DD" as a LOCAL calendar date.
 *
 * Validation steps:
 *  1. The string must match /^\d{4}-\d{2}-\d{2}$/ exactly.
 *  2. Month must be 1–12.
 *  3. Day must be 1–31.
 *  4. The constructed Date is round-tripped: if the local year/month/day
 *     differ from the parsed integers the input was an impossible date
 *     (e.g. Feb 30) that JS normalised forward — such inputs return null.
 *
 * Returns null for any invalid or non-matching input.
 */
export function parseDateOnly(raw: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return null;

  const year  = Number(m[1]);
  const month = Number(m[2]); // 1-based
  const day   = Number(m[3]);

  // Basic range guards before construction
  if (month < 1 || month > 12) return null;
  if (day   < 1 || day   > 31) return null;

  // LOCAL constructor — avoids UTC-midnight shift
  const dt = new Date(year, month - 1, day);

  if (isNaN(dt.getTime())) return null;

  // Round-trip validation: reject silently normalised impossible dates
  if (
    dt.getFullYear() !== year  ||
    dt.getMonth()    !== month - 1 ||
    dt.getDate()     !== day
  ) {
    return null;
  }

  return dt;
}

/**
 * Parses an ISO datetime string.
 *
 * - Strings with an explicit UTC/offset suffix (Z, +HH:MM, -HH:MM) are
 *   passed directly to new Date(), which preserves the offset.
 * - Strings without an offset are also passed to new Date(); the JS engine
 *   treats them as LOCAL time (per ECMAScript spec for datetime-only strings).
 *
 * Returns null if the result is an invalid date.
 */
export function parseDateTimeString(raw: string): Date | null {
  const trimmed = raw.trim();
  const dt = new Date(trimmed);
  return isNaN(dt.getTime()) ? null : dt;
}

// ---------------------------------------------------------------------------
// Top-level dispatcher
// ---------------------------------------------------------------------------

/**
 * Classifies a task dueDate string into one of three outcomes:
 *
 *  - { kind: 'exact',     date }         — a reliably known calendar instant
 *  - { kind: 'ambiguous', raw, tentative? } — string present but not fully
 *                                            determined; must NOT establish
 *                                            a confirmed overdue condition
 *  - { kind: 'missing' }                 — empty, whitespace-only, or undefined
 *
 * Recognition priority:
 *  1. Missing / empty
 *  2. ISO date-only  YYYY-MM-DD
 *  3. ISO datetime   YYYY-MM-DDThh:mm…  (with or without offset)
 *  4. Relative keywords: today, tomorrow, yesterday  (case-insensitive)
 *  5. Everything else → ambiguous (best-effort tentative parse retained for
 *     display only, never for filtering)
 */
export function parseTaskDueDate(raw: string | undefined, nowRef: Date = new Date()): ParsedDate {
  // 1. Missing
  if (raw === undefined || raw === null || raw.trim() === '') {
    return { kind: 'missing' };
  }

  const s     = raw.trim();
  const lower = s.toLowerCase();

  // 2. ISO date-only  YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const dt = parseDateOnly(s);
    if (dt) return { kind: 'exact', date: dt };
    // Matches pattern but invalid calendar date (e.g. 2026-02-30)
    return { kind: 'ambiguous', raw: s };
  }

  // 3. ISO datetime  YYYY-MM-DDThh:mm…
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const dt = parseDateTimeString(s);
    if (dt) return { kind: 'exact', date: dt };
    return { kind: 'ambiguous', raw: s };
  }

  // 4. Relative keywords — resolve to local calendar midnight
  const now = nowRef;
  if (lower === 'today') {
    return { kind: 'exact', date: localMidnight(now) };
  }
  if (lower === 'tomorrow') {
    return { kind: 'exact', date: localMidnightNext(now) };
  }
  if (lower === 'yesterday') {
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    return { kind: 'exact', date: yesterday };
  }

  // 5. Everything else — ambiguous
  //    Attempt a best-effort parse for display purposes only.
  //    The tentative value is explicitly NOT used for overdue filtering.
  const tentative = new Date(s);
  if (!isNaN(tentative.getTime())) {
    return { kind: 'ambiguous', raw: s, tentative };
  }
  return { kind: 'ambiguous', raw: s };
}
