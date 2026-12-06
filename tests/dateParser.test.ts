/**
 * Unit Test Suite — dateParser.ts  (Phase 6.3.3.4 / Stage 7.1)
 *
 * Tests:
 *  A. parseDateOnly()
 *     A1  Valid ISO date-only
 *     A2  Invalid calendar dates (impossible day/month)
 *     A3  Leap-year handling
 *     A4  Strings that do not match the YYYY-MM-DD pattern
 *
 *  B. parseDateTimeString()
 *     B1  UTC offset (Z)
 *     B2  Positive explicit offset (+05:30)
 *     B3  Negative explicit offset (-05:00)
 *     B4  No offset → local time
 *     B5  Garbage input
 *
 *  C. localMidnight() / localMidnightNext()
 *     C1  Boundary: midnight itself
 *     C2  Boundary: 23:59:59.999 of a day
 *     C3  nextMidnight equals midnight of the following day
 *
 *  D. parseTaskDueDate() — missing
 *     D1  undefined
 *     D2  empty string
 *     D3  whitespace-only
 *
 *  E. parseTaskDueDate() — exact ISO date-only
 *     E1  Ordinary valid date
 *     E2  Invalid calendar date → ambiguous
 *     E3  Leap year valid (2024-02-29)
 *     E4  Leap year invalid (2026-02-29)
 *
 *  F. parseTaskDueDate() — exact ISO datetime
 *     F1  With Z suffix
 *     F2  With positive offset
 *     F3  Without offset (treated as local)
 *
 *  G. parseTaskDueDate() — relative keywords
 *     G1  "today"
 *     G2  "TODAY" (case-insensitive)
 *     G3  "tomorrow"
 *     G4  "Tomorrow" (case-insensitive)
 *     G5  "yesterday"
 *
 *  H. parseTaskDueDate() — ambiguous natural language
 *     H1  Month-day without year ("19th Nov")
 *     H2  Named month-day ("Nov 19")
 *     H3  Relative phrase ("next Friday")
 *     H4  Approximate phrase ("sometime soon")
 *     H5  Completely unparseable ("asap!!")
 *
 *  I. Half-open day boundary assertions (integration)
 *     I1  Task due today is NOT overdue at 00:00:00.000 local
 *     I2  Task due yesterday IS overdue at 00:00:00.000 local
 *     I3  Task due today is NOT overdue at 23:59:59.999 local
 *     I4  Task due tomorrow is not today and not overdue
 */

import {
  parseDateOnly,
  parseDateTimeString,
  localMidnight,
  localMidnightNext,
  parseTaskDueDate,
} from '../src/services/dateParser';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string): void {
  if (condition) {
    console.log(`  ✓ ${label}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${label}`);
    failed++;
  }
}

function assertEqual<T>(actual: T, expected: T, label: string): void {
  assert(actual === expected, `${label} [expected: ${JSON.stringify(expected)}, got: ${JSON.stringify(actual)}]`);
}

function section(name: string): void {
  console.log(`\n${name}`);
}

// ---------------------------------------------------------------------------
// A. parseDateOnly()
// ---------------------------------------------------------------------------

section('A. parseDateOnly()');

// A1 — valid ISO date-only
{
  const d = parseDateOnly('2026-11-17');
  assert(d !== null, 'A1a: 2026-11-17 is not null');
  if (d) {
    assertEqual(d.getFullYear(), 2026, 'A1b: year');
    assertEqual(d.getMonth(),    10,   'A1c: month (0-indexed)');
    assertEqual(d.getDate(),     17,   'A1d: day');
    assertEqual(d.getHours(),    0,    'A1e: hours = 0 (local midnight)');
    assertEqual(d.getMinutes(),  0,    'A1f: minutes = 0');
    assertEqual(d.getSeconds(),  0,    'A1g: seconds = 0');
  }
}

// A2 — invalid calendar dates
{
  assert(parseDateOnly('2026-02-30') === null, 'A2a: Feb 30 → null');
  assert(parseDateOnly('2026-04-31') === null, 'A2b: Apr 31 → null');
  assert(parseDateOnly('2026-13-01') === null, 'A2c: month 13 → null');
  assert(parseDateOnly('2026-00-01') === null, 'A2d: month 0 → null');
  assert(parseDateOnly('2026-01-00') === null, 'A2e: day 0 → null');
  assert(parseDateOnly('2026-01-32') === null, 'A2f: day 32 → null');
}

// A3 — leap years
{
  const leapValid = parseDateOnly('2024-02-29');
  assert(leapValid !== null, 'A3a: 2024-02-29 (leap year) is valid');
  if (leapValid) {
    assertEqual(leapValid.getDate(), 29, 'A3b: day is 29');
  }

  assert(parseDateOnly('2026-02-29') === null, 'A3c: 2026-02-29 (non-leap) → null');
  assert(parseDateOnly('1900-02-29') === null, 'A3d: 1900-02-29 (century, non-leap) → null');

  const leapCentury = parseDateOnly('2000-02-29');
  assert(leapCentury !== null, 'A3e: 2000-02-29 (400-year leap) is valid');
}

// A4 — non-matching patterns
{
  assert(parseDateOnly('') === null,              'A4a: empty string → null');
  assert(parseDateOnly('2026-11-17T10:00') === null, 'A4b: datetime string → null');
  assert(parseDateOnly('today') === null,          'A4c: keyword "today" → null');
  assert(parseDateOnly('19th Nov') === null,       'A4d: natural language → null');
  assert(parseDateOnly('11/17/2026') === null,     'A4e: US slash format → null');
}

// ---------------------------------------------------------------------------
// B. parseDateTimeString()
// ---------------------------------------------------------------------------

section('B. parseDateTimeString()');

// B1 — UTC (Z)
{
  const d = parseDateTimeString('2026-11-17T05:30:00Z');
  assert(d !== null, 'B1a: UTC datetime is not null');
  if (d) {
    // getTime() must equal the same instant regardless of local tz
    assertEqual(d.getTime(), new Date('2026-11-17T05:30:00Z').getTime(), 'B1b: correct UTC instant');
  }
}

// B2 — positive explicit offset (+05:30)
{
  const d = parseDateTimeString('2026-11-17T05:30:00+05:30');
  assert(d !== null, 'B2a: +05:30 datetime is not null');
  if (d) {
    // 05:30 +05:30 == 00:00 UTC
    assertEqual(d.getTime(), new Date('2026-11-17T00:00:00Z').getTime(), 'B2b: UTC instant matches 00:00Z');
  }
}

// B3 — negative explicit offset (-05:00)
{
  const d = parseDateTimeString('2026-11-17T10:00:00-05:00');
  assert(d !== null, 'B3a: -05:00 datetime is not null');
  if (d) {
    // 10:00 -05:00 == 15:00 UTC
    assertEqual(d.getTime(), new Date('2026-11-17T15:00:00Z').getTime(), 'B3b: UTC instant matches 15:00Z');
  }
}

// B4 — no offset → local time
{
  const raw = '2026-11-17T10:00:00';
  const d = parseDateTimeString(raw);
  assert(d !== null, 'B4a: no-offset datetime is not null');
  if (d) {
    // We cannot know the exact UTC time without knowing the test machine's tz,
    // but we can verify it round-trips as local 10:00 on Nov 17.
    assertEqual(d.getHours(), 10, 'B4b: local hours = 10');
    // Month/day also correct in local time
    const ref = new Date(2026, 10, 17, 10, 0, 0); // local constructor
    assertEqual(d.getTime(), ref.getTime(), 'B4c: matches local constructor equivalent');
  }
}

// B5 — garbage
{
  assert(parseDateTimeString('not-a-date') === null, 'B5a: garbage → null');
  assert(parseDateTimeString('') === null,           'B5b: empty → null');
}

// ---------------------------------------------------------------------------
// C. localMidnight() / localMidnightNext()
// ---------------------------------------------------------------------------

section('C. localMidnight() / localMidnightNext()');

// C1 — midnight itself as input
{
  const midnight = new Date(2026, 10, 17, 0, 0, 0, 0); // local Nov 17 00:00
  const lm = localMidnight(midnight);
  assertEqual(lm.getFullYear(), 2026, 'C1a: year');
  assertEqual(lm.getMonth(),    10,   'C1b: month (0-indexed)');
  assertEqual(lm.getDate(),     17,   'C1c: day');
  assertEqual(lm.getHours(),    0,    'C1d: hours = 0');
  assertEqual(lm.getMinutes(),  0,    'C1e: minutes = 0');
  assertEqual(lm.getMilliseconds(), 0, 'C1f: ms = 0');
}

// C2 — 23:59:59.999 → same local midnight
{
  const endOfDay = new Date(2026, 10, 17, 23, 59, 59, 999);
  const lm = localMidnight(endOfDay);
  assertEqual(lm.getDate(),  17, 'C2a: still Nov 17');
  assertEqual(lm.getHours(), 0,  'C2b: hours = 0');
}

// C3 — nextMidnight is midnight of the following day
{
  const d = new Date(2026, 10, 17, 14, 30, 0); // mid-afternoon Nov 17
  const nm = localMidnightNext(d);
  assertEqual(nm.getDate(),  18, 'C3a: next day = 18');
  assertEqual(nm.getHours(), 0,  'C3b: hours = 0');
  assertEqual(nm.getMonth(), 10, 'C3c: still November');

  // Month boundary: Nov 30 → Dec 1
  const nov30 = new Date(2026, 10, 30, 10, 0, 0);
  const dec1  = localMidnightNext(nov30);
  assertEqual(dec1.getMonth(), 11, 'C3d: wraps to December (month 11)');
  assertEqual(dec1.getDate(),  1,  'C3e: day = 1');

  // Year boundary: Dec 31 → Jan 1
  const dec31 = new Date(2026, 11, 31, 10, 0, 0);
  const jan1  = localMidnightNext(dec31);
  assertEqual(jan1.getFullYear(), 2027, 'C3f: wraps to 2027');
  assertEqual(jan1.getMonth(),    0,    'C3g: January (month 0)');
  assertEqual(jan1.getDate(),     1,    'C3h: day = 1');
}

// ---------------------------------------------------------------------------
// D. parseTaskDueDate() — missing
// ---------------------------------------------------------------------------

section('D. parseTaskDueDate() — missing');

{
  const r1 = parseTaskDueDate(undefined);
  assertEqual(r1.kind, 'missing', 'D1: undefined → missing');

  const r2 = parseTaskDueDate('');
  assertEqual(r2.kind, 'missing', 'D2: empty string → missing');

  const r3 = parseTaskDueDate('   ');
  assertEqual(r3.kind, 'missing', 'D3: whitespace-only → missing');
}

// ---------------------------------------------------------------------------
// E. parseTaskDueDate() — exact ISO date-only
// ---------------------------------------------------------------------------

section('E. parseTaskDueDate() — exact ISO date-only');

// E1 — ordinary valid date
{
  const r = parseTaskDueDate('2026-11-17');
  assertEqual(r.kind, 'exact', 'E1a: kind = exact');
  if (r.kind === 'exact') {
    assertEqual(r.date.getFullYear(), 2026, 'E1b: year');
    assertEqual(r.date.getMonth(),    10,   'E1c: month');
    assertEqual(r.date.getDate(),     17,   'E1d: day');
    assertEqual(r.date.getHours(),    0,    'E1e: local midnight (hours = 0)');
  }
}

// E2 — invalid calendar date → ambiguous (not null, not exact)
{
  const r = parseTaskDueDate('2026-02-30');
  assertEqual(r.kind, 'ambiguous', 'E2a: Feb 30 → ambiguous');
  if (r.kind === 'ambiguous') {
    assertEqual(r.raw, '2026-02-30', 'E2b: raw string preserved');
  }
}

// E3 — leap year valid
{
  const r = parseTaskDueDate('2024-02-29');
  assertEqual(r.kind, 'exact', 'E3a: 2024-02-29 → exact');
  if (r.kind === 'exact') {
    assertEqual(r.date.getDate(), 29, 'E3b: day = 29');
  }
}

// E4 — leap year invalid
{
  const r = parseTaskDueDate('2026-02-29');
  assertEqual(r.kind, 'ambiguous', 'E4: 2026-02-29 → ambiguous');
}

// ---------------------------------------------------------------------------
// F. parseTaskDueDate() — exact ISO datetime
// ---------------------------------------------------------------------------

section('F. parseTaskDueDate() — exact ISO datetime');

// F1 — with Z
{
  const r = parseTaskDueDate('2026-11-17T00:00:00Z');
  assertEqual(r.kind, 'exact', 'F1a: Z datetime → exact');
  if (r.kind === 'exact') {
    assertEqual(r.date.getTime(), new Date('2026-11-17T00:00:00Z').getTime(), 'F1b: correct instant');
  }
}

// F2 — positive offset
{
  const r = parseTaskDueDate('2026-11-17T05:30:00+05:30');
  assertEqual(r.kind, 'exact', 'F2a: +05:30 datetime → exact');
  if (r.kind === 'exact') {
    assertEqual(r.date.getTime(), new Date('2026-11-17T00:00:00Z').getTime(), 'F2b: correct UTC instant');
  }
}

// F3 — no offset → local time
{
  const r = parseTaskDueDate('2026-11-17T10:00:00');
  assertEqual(r.kind, 'exact', 'F3a: no-offset datetime → exact');
  if (r.kind === 'exact') {
    assertEqual(r.date.getHours(), 10, 'F3b: local hour = 10');
  }
}

// ---------------------------------------------------------------------------
// G. parseTaskDueDate() — relative keywords
// ---------------------------------------------------------------------------

section('G. parseTaskDueDate() — relative keywords');

{
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrowMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const yesterdayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);

  // G1 — "today"
  {
    const r = parseTaskDueDate('today');
    assertEqual(r.kind, 'exact', 'G1a: "today" → exact');
    if (r.kind === 'exact') {
      assertEqual(r.date.getTime(), todayMidnight.getTime(), 'G1b: equals local midnight today');
    }
  }

  // G2 — "TODAY" (case-insensitive)
  {
    const r = parseTaskDueDate('TODAY');
    assertEqual(r.kind, 'exact', 'G2a: "TODAY" → exact');
    if (r.kind === 'exact') {
      assertEqual(r.date.getTime(), todayMidnight.getTime(), 'G2b: same as "today"');
    }
  }

  // G3 — "tomorrow"
  {
    const r = parseTaskDueDate('tomorrow');
    assertEqual(r.kind, 'exact', 'G3a: "tomorrow" → exact');
    if (r.kind === 'exact') {
      assertEqual(r.date.getTime(), tomorrowMidnight.getTime(), 'G3b: equals next local midnight');
    }
  }

  // G4 — "Tomorrow" (mixed case)
  {
    const r = parseTaskDueDate('Tomorrow');
    assertEqual(r.kind, 'exact', 'G4a: "Tomorrow" → exact');
    if (r.kind === 'exact') {
      assertEqual(r.date.getTime(), tomorrowMidnight.getTime(), 'G4b: same as "tomorrow"');
    }
  }

  // G5 — "yesterday"
  {
    const r = parseTaskDueDate('yesterday');
    assertEqual(r.kind, 'exact', 'G5a: "yesterday" → exact');
    if (r.kind === 'exact') {
      assertEqual(r.date.getTime(), yesterdayMidnight.getTime(), 'G5b: equals yesterday local midnight');
    }
  }
}

// ---------------------------------------------------------------------------
// H. parseTaskDueDate() — ambiguous natural language
// ---------------------------------------------------------------------------

section('H. parseTaskDueDate() — ambiguous natural language');

{
  const ambiguousCases: Array<[string, string]> = [
    ['19th Nov',     'H1: month-day without year'],
    ['Nov 19',       'H2: named month-day'],
    ['next Friday',  'H3: relative phrase'],
    ['sometime soon','H4: approximate phrase'],
    ['asap!!',       'H5: unparseable'],
  ];

  for (const [input, label] of ambiguousCases) {
    const r = parseTaskDueDate(input);
    assertEqual(r.kind, 'ambiguous', label);
    if (r.kind === 'ambiguous') {
      assertEqual(r.raw, input, `${label} — raw preserved`);
    }
  }
}

// ---------------------------------------------------------------------------
// I. Half-open day boundary assertions
// ---------------------------------------------------------------------------

section('I. Half-open day boundary assertions');

// Helper: simulate overdue check using the same logic as the ranking engine will use.
function isOverdue(parsedDate: Date, nowRef: Date): boolean {
  return parsedDate < localMidnight(nowRef);
}

function isTodayBoundary(parsedDate: Date, nowRef: Date): boolean {
  return parsedDate >= localMidnight(nowRef) && parsedDate < localMidnightNext(nowRef);
}

// I1 — task due today is NOT overdue at 00:00:00.000 local
{
  const nowRef = new Date(2026, 10, 17, 0, 0, 0, 0); // local Nov 17 00:00
  const dueToday = parseDateOnly('2026-11-17')!;
  assert(!isOverdue(dueToday, nowRef),    'I1a: due today, at midnight — NOT overdue');
  assert(isTodayBoundary(dueToday, nowRef),'I1b: due today, at midnight — IS today');
}

// I2 — task due yesterday IS overdue at 00:00:00.000 local today
{
  const nowRef    = new Date(2026, 10, 17, 0, 0, 0, 0);
  const dueYester = parseDateOnly('2026-11-16')!;
  assert(isOverdue(dueYester, nowRef),     'I2a: due yesterday — IS overdue');
  assert(!isTodayBoundary(dueYester, nowRef),'I2b: due yesterday — NOT today');
}

// I3 — task due today is NOT overdue at 23:59:59.999 local
{
  const nowRef   = new Date(2026, 10, 17, 23, 59, 59, 999);
  const dueToday = parseDateOnly('2026-11-17')!;
  assert(!isOverdue(dueToday, nowRef),    'I3a: due today, end of day — NOT overdue');
  assert(isTodayBoundary(dueToday, nowRef),'I3b: due today, end of day — IS today');
}

// I4 — task due tomorrow is not today and not overdue
{
  const nowRef      = new Date(2026, 10, 17, 10, 0, 0, 0);
  const dueTomorrow = parseDateOnly('2026-11-18')!;
  assert(!isOverdue(dueTomorrow, nowRef),     'I4a: due tomorrow — NOT overdue');
  assert(!isTodayBoundary(dueTomorrow, nowRef),'I4b: due tomorrow — NOT today');
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

console.log(`\n${'─'.repeat(60)}`);
const total = passed + failed;
if (failed === 0) {
  console.log(`✅ All ${total} assertions passed.`);
} else {
  console.log(`❌ ${failed} of ${total} assertions FAILED.`);
  process.exit(1);
}
