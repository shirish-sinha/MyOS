/**
 * demoData.ts
 *
 * Retained only for the DayProgress shape used to generate the
 * live weekly-progress skeleton. All personal placeholder values
 * (Alex Rivera, demo tasks, demo projects, demo deadlines, hardcoded
 * focus goal) have been removed in Stage 2.3.
 */

import type { DayProgress } from '../types';

/**
 * Returns a 7-element array covering the past 7 calendar days.
 * All counts start at zero — real values are filled in by useDashboardData
 * from actual MongoDB task records.
 */
export function buildEmptyWeekProgress(): DayProgress[] {
  const days: DayProgress[] = [];
  const now = new Date();
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    days.push({
      day: dayNames[d.getDay()],
      fullDate: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      isoDate: d.toISOString().split('T')[0],
      completedCount: 0,
      targetCount: 0,
      rate: 0,
    });
  }
  return days;
}
