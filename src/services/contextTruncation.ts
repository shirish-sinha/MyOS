/**
 * Deterministic Section-Aware AI Context Truncation — Phase 6.3.3.4 / Stage 7.4
 *
 * Implements a pure, deterministic utility to keep AI context within an
 * approximate soft limit (~8,000 characters by default) while:
 *  1. Preserving section priority using explicit ordering:
 *     Statistics (1) -> Scope (2) -> Tasks (3) -> Projects (4) -> Focus (5) -> Habits (6) -> Profile (7)
 *  2. Keeping individual records intact: NEVER slices a record halfway.
 *  3. Skipping oversized records while continuing to evaluate smaller later records.
 *  4. Clearly disclosing all omitted sections and records.
 *  5. Retaining essential metadata even if it exceeds budget, reporting that condition explicitly.
 *  6. Deduplicating identical records safely.
 *  7. Ensuring pure, immutable behavior across repeated calls.
 */

// ---------------------------------------------------------------------------
// Constants & Priorities
// ---------------------------------------------------------------------------

export const DEFAULT_SOFT_CHARACTER_LIMIT = 8000;

export type SectionType =
  | 'statistics'
  | 'scope'
  | 'tasks'
  | 'projects'
  | 'focus'
  | 'habits'
  | 'profile';

export const SECTION_PRIORITIES: Record<SectionType, number> = {
  statistics: 1, // Highest / Essential
  scope: 2,      // Essential grounding
  tasks: 3,      // Core ranked items
  projects: 4,   // Projects
  focus: 5,      // Daily focus statistics
  habits: 6,     // Habits & consistency
  profile: 7,    // Personal profile preferences (lowest priority under tight budget)
};

export const SECTION_DISPLAY_TITLES: Record<SectionType, string> = {
  statistics: 'DETERMINISTIC STATISTICS',
  scope: 'SCOPE & INTENT DIRECTIVE',
  tasks: 'CONFIRMED RELEVANT TASKS',
  projects: 'CONFIRMED RELEVANT PROJECTS',
  focus: 'TODAY FOCUS SESSIONS',
  habits: 'CONFIRMED HABITS & CONSISTENCY',
  profile: 'PERSONAL WORKING PROFILE',
};

// ---------------------------------------------------------------------------
// Public Types
// ---------------------------------------------------------------------------

export interface ContextRecord {
  /** Optional stable record identifier (e.g. task ID or project ID) for deduplication */
  id?: string;
  /** Complete formatted text of the record */
  content: string;
  /** Optional rank or order index (1-based) */
  rank?: number;
}

export interface ContextSectionInput {
  type: SectionType;
  /** Optional custom title override */
  title?: string;
  /** Static block text for atomic sections (e.g. statistics or scope directives) */
  headerText?: string;
  /** Discrete records for record-bearing sections */
  records?: Array<ContextRecord | string>;
  /** Explicit essential flag (statistics and scope default to essential) */
  isEssential?: boolean;
}

export interface SectionTruncationReport {
  type: SectionType;
  title: string;
  priority: number;
  isIncluded: boolean;
  isOmitted: boolean;
  recordsAvailable: number;
  recordsIncluded: number;
  recordsOmitted: number;
  omissionReason?: string;
}

export interface TruncationSummary {
  /** The final assembled context string */
  formattedContext: string;
  /** Total character count of formattedContext */
  totalChars: number;
  /** The configured soft character limit */
  charLimit: number;
  /** Whether any record or section was omitted due to character budget */
  isTruncated: boolean;
  /** Whether essential metadata alone exceeded the charLimit */
  essentialMetadataExceededLimit: boolean;
  /** Detailed breakdown per section */
  sections: SectionTruncationReport[];
  /** Total available records across all record-bearing sections */
  totalRecordsAvailable: number;
  /** Total records included in the final context */
  totalRecordsIncluded: number;
  /** Total records omitted from the final context */
  totalRecordsOmitted: number;
  /** Human-readable disclosure lines */
  disclosures: string[];
}

export interface TruncationOptions {
  /** Configured soft character limit. Defaults to 8,000. */
  maxChars?: number;
  /** Custom data source label (e.g. 'MongoDB', 'IndexedDB Fallback'). */
  sourceLabel?: string;
}

// ---------------------------------------------------------------------------
// Internal Section Descriptor
// ---------------------------------------------------------------------------

interface PreparedSection {
  type: SectionType;
  priority: number;
  title: string;
  isEssential: boolean;
  headerText?: string;
  records: ContextRecord[];
}

// ---------------------------------------------------------------------------
// Helper Functions
// ---------------------------------------------------------------------------

/**
 * Normalizes and deduplicates records in a section.
 */
function normalizeRecords(rawRecords: Array<ContextRecord | string> | undefined): ContextRecord[] {
  if (!rawRecords || rawRecords.length === 0) return [];

  const seenIds = new Set<string>();
  const seenContent = new Set<string>();
  const result: ContextRecord[] = [];

  for (let i = 0; i < rawRecords.length; i++) {
    const item = rawRecords[i];
    const rec: ContextRecord = typeof item === 'string'
      ? { content: item.trim(), rank: i + 1 }
      : { ...item, content: item.content.trim(), rank: item.rank ?? (i + 1) };

    if (!rec.content) continue;

    // Deduplication check
    if (rec.id && rec.id.trim() !== '') {
      const cleanId = rec.id.trim();
      if (seenIds.has(cleanId)) continue;
      seenIds.add(cleanId);
      result.push(rec);
      continue;
    }

    // Only deduplicate by content if record has no ID
    if (seenContent.has(rec.content)) {
      continue;
    }
    seenContent.add(rec.content);

    result.push(rec);
  }

  return result;
}

/**
 * Builds the top-level context header envelope.
 */
function buildEnvelopeHeader(
  charLimit: number,
  taskCounts?: { shown: number; total: number },
  sourceLabel = 'MongoDB'
): string {
  const lines: string[] = ['=== MY LIFE OS CONTEXT ==='];
  const poolNote = taskCounts && taskCounts.total > 0
    ? ` Showing ${taskCounts.shown} of ${taskCounts.total} matching tasks.`
    : '';
  lines.push(`[Approximate: ~${charLimit.toLocaleString()} char budget.${poolNote} Source: ${sourceLabel}]`);
  return lines.join('\n');
}

const ENVELOPE_FOOTER = '=== END CONTEXT ===';

/**
 * Pure function that assembles the complete formatted context string from
 * the current candidate selections. Used for exact character budget checking.
 */
function assembleContext(
  sections: PreparedSection[],
  includedMap: Map<SectionType, ContextRecord[]>,
  omittedSections: Set<SectionType>,
  charLimit: number,
  sourceLabel: string,
  essentialExceeded: boolean
): string {
  const tasksSection = sections.find(s => s.type === 'tasks');
  const tasksShown = tasksSection ? (includedMap.get('tasks')?.length ?? 0) : 0;
  const tasksTotal = tasksSection ? tasksSection.records.length : 0;

  const header = buildEnvelopeHeader(
    charLimit,
    tasksTotal > 0 ? { shown: tasksShown, total: tasksTotal } : undefined,
    sourceLabel
  );

  const lines: string[] = [header];

  if (essentialExceeded) {
    lines.push(`\n[WARNING: Essential metadata alone exceeds configured soft limit (> ${charLimit} chars)]`);
  }

  for (const s of sections) {
    if (omittedSections.has(s.type)) {
      lines.push(`\n[Section omitted: ${s.title} — exceeded char budget]`);
      continue;
    }

    const included = includedMap.get(s.type) ?? [];
    const omittedCount = s.records.length - included.length;

    // If section has no headerText and no included records
    if (!s.headerText && included.length === 0) {
      if (s.records.length > 0) {
        lines.push(`\n[Section omitted: ${s.title} — exceeded char budget]`);
      }
      continue;
    }

    lines.push(`\n### ${s.title}`);
    if (s.headerText) {
      lines.push(s.headerText);
    }

    for (const rec of included) {
      lines.push(rec.content);
    }

    if (omittedCount > 0) {
      if (s.type === 'tasks') {
        const includedRanks = new Set(included.map(r => r.rank));
        const omittedRanks = s.records
          .filter(r => !includedRanks.has(r.rank))
          .map(r => r.rank ?? 0)
          .filter(r => r > 0);

        const isContiguous = omittedRanks.length > 0 &&
          omittedRanks.every((r, idx) => idx === 0 || r === omittedRanks[idx - 1] + 1);

        if (isContiguous && omittedRanks.length > 1) {
          lines.push(`[${omittedCount} additional task(s) omitted — score rank ${omittedRanks[0]}–${omittedRanks[omittedRanks.length - 1]}]`);
        } else if (omittedRanks.length > 0) {
          lines.push(`[${omittedCount} additional task(s) omitted — score rank(s): ${omittedRanks.join(', ')}]`);
        } else {
          lines.push(`[${omittedCount} additional task(s) omitted due to char limit]`);
        }
      } else {
        lines.push(`[${omittedCount} record(s) omitted from ${s.title} due to char limit]`);
      }
    }
  }

  lines.push(`\n${ENVELOPE_FOOTER}`);
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Core Truncation Engine
// ---------------------------------------------------------------------------

/**
 * Pure, deterministic utility that truncates context to fit within a soft character budget.
 */
export function truncateContext(
  sections: ContextSectionInput[],
  options: TruncationOptions = {}
): TruncationSummary {
  const charLimit = options.maxChars ?? DEFAULT_SOFT_CHARACTER_LIMIT;
  const sourceLabel = options.sourceLabel ?? 'MongoDB';

  if (!sections || sections.length === 0) {
    const emptyContext = `${buildEnvelopeHeader(charLimit, undefined, sourceLabel)}\n\n(No context data available)\n\n${ENVELOPE_FOOTER}`;
    return {
      formattedContext: emptyContext,
      totalChars: emptyContext.length,
      charLimit,
      isTruncated: false,
      essentialMetadataExceededLimit: false,
      sections: [],
      totalRecordsAvailable: 0,
      totalRecordsIncluded: 0,
      totalRecordsOmitted: 0,
      disclosures: [],
    };
  }

  // 1. Sort sections by explicit priority order (Priority 1 first, Priority 7 last)
  const sortedSections = [...sections].sort((a, b) => {
    const prioA = SECTION_PRIORITIES[a.type] ?? 99;
    const prioB = SECTION_PRIORITIES[b.type] ?? 99;
    return prioA - prioB;
  });

  // 2. Prepare normalized section descriptors
  const prepared: PreparedSection[] = sortedSections.map(sec => {
    const isEssential = sec.isEssential ?? (sec.type === 'statistics' || sec.type === 'scope');
    return {
      type: sec.type,
      priority: SECTION_PRIORITIES[sec.type] ?? 99,
      title: sec.title ?? SECTION_DISPLAY_TITLES[sec.type] ?? sec.type.toUpperCase(),
      isEssential,
      headerText: sec.headerText?.trim(),
      records: normalizeRecords(sec.records),
    };
  });

  let totalRecordsAvailable = 0;
  for (const s of prepared) {
    totalRecordsAvailable += s.records.length;
  }

  // State maps
  const includedMap = new Map<SectionType, ContextRecord[]>();
  const omittedSections = new Set<SectionType>();

  // Initialize non-essential sections as omitted initially
  for (const s of prepared) {
    includedMap.set(s.type, []);
    if (!s.isEssential) {
      omittedSections.add(s.type);
    }
  }

  // 3. Test essential metadata alone
  const baseEssentialText = assembleContext(
    prepared,
    includedMap,
    omittedSections,
    charLimit,
    sourceLabel,
    false
  );

  const essentialMetadataExceededLimit = baseEssentialText.length > charLimit;
  const disclosures: string[] = [];

  if (essentialMetadataExceededLimit) {
    disclosures.push(
      `Essential metadata (${baseEssentialText.length} chars) exceeds the configured character limit (${charLimit} chars).`
    );
  } else {
    // 4. Greedily allocate non-essential sections in priority order
    for (const s of prepared) {
      if (s.isEssential) continue;

      // Skip completely empty sections
      if (!s.headerText && s.records.length === 0) {
        omittedSections.delete(s.type);
        continue;
      }

      // Try un-omitting this section
      omittedSections.delete(s.type);
      const testSectionBase = assembleContext(
        prepared,
        includedMap,
        omittedSections,
        charLimit,
        sourceLabel,
        false
      );

      if (testSectionBase.length > charLimit) {
        // Section cannot fit at all -> keep omitted
        omittedSections.add(s.type);
        disclosures.push(`Section "${s.title}" omitted (${s.records.length} records dropped) due to character budget.`);
        continue;
      }

      // Section base fits! Now greedily evaluate records
      const currentIncluded: ContextRecord[] = [];
      let recordsOmittedCount = 0;

      for (const rec of s.records) {
        // Test adding this record
        includedMap.set(s.type, [...currentIncluded, rec]);
        const testRecordText = assembleContext(
          prepared,
          includedMap,
          omittedSections,
          charLimit,
          sourceLabel,
          false
        );

        if (testRecordText.length <= charLimit) {
          currentIncluded.push(rec);
        } else {
          // Record too large to fit in remaining budget -> skip without slicing
          recordsOmittedCount++;
          includedMap.set(s.type, currentIncluded);
        }
      }

      // If no records could fit and section has no static header text, re-omit the section
      if (!s.headerText && currentIncluded.length === 0 && s.records.length > 0) {
        omittedSections.add(s.type);
        disclosures.push(`Section "${s.title}" omitted (${s.records.length} records) due to character budget.`);
      } else if (recordsOmittedCount > 0) {
        disclosures.push(
          `Section "${s.title}": included ${currentIncluded.length} of ${s.records.length} records (${recordsOmittedCount} omitted).`
        );
      }
    }
  }

  // 5. Final assembly
  const finalFormattedContext = assembleContext(
    prepared,
    includedMap,
    omittedSections,
    charLimit,
    sourceLabel,
    essentialMetadataExceededLimit
  );

  let totalRecordsIncluded = 0;
  let totalRecordsOmitted = 0;

  const sectionReports: SectionTruncationReport[] = prepared.map(s => {
    const isOmitted = omittedSections.has(s.type);
    const included = includedMap.get(s.type) ?? [];
    const omitted = s.records.length - included.length;

    totalRecordsIncluded += included.length;
    totalRecordsOmitted += omitted;

    return {
      type: s.type,
      title: s.title,
      priority: s.priority,
      isIncluded: !isOmitted,
      isOmitted,
      recordsAvailable: s.records.length,
      recordsIncluded: included.length,
      recordsOmitted: omitted,
      omissionReason: isOmitted ? 'Exceeded character limit' : undefined,
    };
  });

  const isTruncated = totalRecordsOmitted > 0 || omittedSections.size > 0 || essentialMetadataExceededLimit;

  return {
    formattedContext: finalFormattedContext,
    totalChars: finalFormattedContext.length,
    charLimit,
    isTruncated,
    essentialMetadataExceededLimit,
    sections: sectionReports,
    totalRecordsAvailable,
    totalRecordsIncluded,
    totalRecordsOmitted,
    disclosures,
  };
}
