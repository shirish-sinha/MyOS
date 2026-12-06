import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  TrendingDown,
  Minus,
  CheckCircle2,
  Clock,
  Flame,
  FolderKanban,
  Sparkles,
  Save,
  Check,
  AlertCircle,
  Target,
  ArrowRight,
  Info,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import type { WeeklyReviewAnalytics } from '../types';
import {
  apiGetWeeklyReviewAnalytics,
  apiGetWeeklyReview,
  apiSaveWeeklyReview,
} from '../services/api';

function getLocalDateString(d = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateString(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function getMondayOf(d: Date): string {
  const date = new Date(d);
  const day = date.getDay();
  const diff = date.getDate() - day + (day === 0 ? -6 : 1);
  date.setDate(diff);
  return getLocalDateString(date);
}

function getSundayOf(d: Date): string {
  const mondayStr = getMondayOf(d);
  const monday = parseDateString(mondayStr);
  monday.setDate(monday.getDate() + 6);
  return getLocalDateString(monday);
}

export const WeeklyReviewPage: React.FC = () => {
  const today = useMemo(() => new Date(), []);
  const currentWeekMonday = useMemo(() => getMondayOf(today), [today]);
  const currentWeekSunday = useMemo(() => getSundayOf(today), [today]);

  // Selected date range (defaults to current week Monday-Sunday)
  const [startDate, setStartDate] = useState<string>(currentWeekMonday);
  const [endDate, setEndDate] = useState<string>(currentWeekSunday);
  const [isCustomRange, setIsCustomRange] = useState<boolean>(false);
  const [customStart, setCustomStart] = useState<string>(currentWeekMonday);
  const [customEnd, setCustomEnd] = useState<string>(currentWeekSunday);

  // Analytics data from MongoDB
  const [analytics, setAnalytics] = useState<WeeklyReviewAnalytics | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Weekly Reflection & Planning state
  const [wentWell, setWentWell] = useState<string>('');
  const [challenges, setChallenges] = useState<string>('');
  const [nextWeekMainPriority, setNextWeekMainPriority] = useState<string>('');
  const [nextWeekSecondary1, setNextWeekSecondary1] = useState<string>('');
  const [nextWeekSecondary2, setNextWeekSecondary2] = useState<string>('');
  const [nextWeekImprovement, setNextWeekImprovement] = useState<string>('');

  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveErrorMessage, setSaveErrorMessage] = useState<string>('');

  // Load analytics and saved reflection for the active period
  const loadReviewData = useCallback(async () => {
    try {
      setIsLoading(true);
      setLoadError(null);

      const [analyticsData, reviewData] = await Promise.all([
        apiGetWeeklyReviewAnalytics(startDate, endDate),
        apiGetWeeklyReview(startDate).catch(() => null),
      ]);

      setAnalytics(analyticsData);

      if (reviewData) {
        setWentWell(reviewData.wentWell || '');
        setChallenges(reviewData.challenges || '');
        setNextWeekMainPriority(reviewData.nextWeekMainPriority || '');
        const sec = reviewData.nextWeekSecondaryPriorities || [];
        setNextWeekSecondary1(sec[0] || '');
        setNextWeekSecondary2(sec[1] || '');
        setNextWeekImprovement(reviewData.nextWeekImprovement || '');
        setSaveStatus('saved');
      } else {
        setWentWell('');
        setChallenges('');
        setNextWeekMainPriority('');
        setNextWeekSecondary1('');
        setNextWeekSecondary2('');
        setNextWeekImprovement('');
        setSaveStatus('idle');
      }
    } catch (err) {
      console.error('Failed to load weekly review analytics:', err);
      setLoadError(err instanceof Error ? err.message : 'Failed to retrieve analytics');
    } finally {
      setIsLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    loadReviewData();
  }, [loadReviewData]);

  // Period navigation helpers
  const handleSelectThisWeek = () => {
    setIsCustomRange(false);
    setStartDate(currentWeekMonday);
    setEndDate(currentWeekSunday);
  };

  const handleSelectLastWeek = () => {
    setIsCustomRange(false);
    const lastMonday = parseDateString(currentWeekMonday);
    lastMonday.setDate(lastMonday.getDate() - 7);
    const lastSunday = parseDateString(currentWeekSunday);
    lastSunday.setDate(lastSunday.getDate() - 7);
    setStartDate(getLocalDateString(lastMonday));
    setEndDate(getLocalDateString(lastSunday));
  };

  const handleNavigateWeek = (offsetWeeks: number) => {
    setIsCustomRange(false);
    const startD = parseDateString(startDate);
    startD.setDate(startD.getDate() + offsetWeeks * 7);
    const endD = parseDateString(endDate);
    endD.setDate(endD.getDate() + offsetWeeks * 7);
    setStartDate(getLocalDateString(startD));
    setEndDate(getLocalDateString(endD));
  };

  const handleApplyCustomRange = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customStart || !customEnd) return;
    if (customStart > customEnd) return;
    setStartDate(customStart);
    setEndDate(customEnd);
  };

  // Save Reflection & Next-Week Plan
  const handleSaveReflection = async () => {
    try {
      setSaveStatus('saving');
      const secondaries = [nextWeekSecondary1.trim(), nextWeekSecondary2.trim()].filter(Boolean);

      await apiSaveWeeklyReview({
        weekStart: startDate,
        weekEnd: endDate,
        wentWell: wentWell.trim(),
        challenges: challenges.trim(),
        nextWeekMainPriority: nextWeekMainPriority.trim(),
        nextWeekSecondaryPriorities: secondaries,
        nextWeekImprovement: nextWeekImprovement.trim(),
      });

      setSaveStatus('saved');
      setTimeout(() => {
        setSaveStatus((prev) => (prev === 'saved' ? 'idle' : prev));
      }, 3000);
    } catch (err) {
      console.error('Failed to save reflection:', err);
      setSaveStatus('error');
      setSaveErrorMessage(err instanceof Error ? err.message : 'Save failed');
    }
  };

  // Format date range header for presentation
  const formattedPeriodLabel = useMemo(() => {
    const s = parseDateString(startDate);
    const e = parseDateString(endDate);
    const sStr = s.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const eStr = e.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    return `${sStr} – ${eStr}`;
  }, [startDate, endDate]);

  const isCurrentWeek = startDate === currentWeekMonday && endDate === currentWeekSunday;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Weekly Review"
        description="Reflect, reset, and align goals for the week ahead with real MongoDB metrics."
        badge={
          <Badge variant="accent">
            <Calendar className="w-3 h-3 mr-1" />
            Weekly Cadence
          </Badge>
        }
      />

      {/* Date Range Navigation Toolbar */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        {/* Navigation buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => handleNavigateWeek(-1)}
              title="Previous Week"
              className="p-1.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-white transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleNavigateWeek(1)}
              title="Next Week"
              className="p-1.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-white transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleSelectThisWeek}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              isCurrentWeek && !isCustomRange
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            This Week
          </button>

          <button
            type="button"
            onClick={handleSelectLastWeek}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
          >
            Last Week
          </button>

          <button
            type="button"
            onClick={() => setIsCustomRange(!isCustomRange)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              isCustomRange
                ? 'bg-slate-800 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Custom Range
          </button>
        </div>

        {/* Current Active Date Display */}
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-blue-600" />
          <span className="text-sm font-bold text-slate-900 tracking-tight">
            {formattedPeriodLabel}
          </span>
          {isCurrentWeek && (
            <Badge variant="accent" size="sm">
              Current
            </Badge>
          )}
        </div>
      </div>

      {/* Custom Range Drawer */}
      {isCustomRange && (
        <form
          onSubmit={handleApplyCustomRange}
          className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center gap-3 text-xs animate-in fade-in duration-150"
        >
          <span className="font-semibold text-slate-700">Custom Review Window:</span>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800 font-mono text-xs"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800 font-mono text-xs"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold transition-colors cursor-pointer"
          >
            Apply Range
          </button>
        </form>
      )}

      {loadError && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>Error loading review data: {loadError}</span>
        </div>
      )}

      {/* Primary KPI Overview Cards (with Comparative Deltas) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* 1. Tasks Closed */}
        <Card className="p-5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Tasks Closed
            </span>
            <div className="p-1.5 rounded-lg bg-blue-50 text-blue-600">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-2">
            {isLoading ? '—' : analytics?.tasks.completedCount || 0}
          </div>
          <div className="flex items-center gap-1.5 text-xs mt-2">
            {analytics?.comparison.hasPreviousData ? (
              analytics.comparison.tasksCompletedDiff > 0 ? (
                <span className="text-emerald-600 font-semibold flex items-center gap-0.5">
                  <TrendingUp className="w-3.5 h-3.5" />
                  +{analytics.comparison.tasksCompletedDiff} vs prev
                </span>
              ) : analytics.comparison.tasksCompletedDiff < 0 ? (
                <span className="text-slate-500 font-semibold flex items-center gap-0.5">
                  <TrendingDown className="w-3.5 h-3.5" />
                  {analytics.comparison.tasksCompletedDiff} vs prev
                </span>
              ) : (
                <span className="text-slate-500 flex items-center gap-0.5">
                  <Minus className="w-3.5 h-3.5" /> Same as prev
                </span>
              )
            ) : (
              <span className="text-slate-400 text-[11px]">
                {isLoading ? 'Loading...' : 'First tracked period'}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {analytics ? `${analytics.tasks.createdCount} created in period` : ''}
          </p>
        </Card>

        {/* 2. Focus Time */}
        <Card className="p-5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Deep Work Time
            </span>
            <div className="p-1.5 rounded-lg bg-purple-50 text-purple-600">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-2">
            {isLoading
              ? '—'
              : (analytics?.focus.totalFocusMinutes || 0) >= 60
              ? `${Math.floor((analytics?.focus.totalFocusMinutes || 0) / 60)}h ${
                  (analytics?.focus.totalFocusMinutes || 0) % 60
                }m`
              : `${analytics?.focus.totalFocusMinutes || 0}m`}
          </div>
          <div className="flex items-center gap-1.5 text-xs mt-2">
            {analytics?.comparison.hasPreviousData ? (
              analytics.comparison.focusMinutesDiff > 0 ? (
                <span className="text-emerald-600 font-semibold flex items-center gap-0.5">
                  <TrendingUp className="w-3.5 h-3.5" />
                  +{analytics.comparison.focusMinutesDiff}m vs prev
                </span>
              ) : analytics.comparison.focusMinutesDiff < 0 ? (
                <span className="text-slate-500 font-semibold flex items-center gap-0.5">
                  <TrendingDown className="w-3.5 h-3.5" />
                  {analytics.comparison.focusMinutesDiff}m vs prev
                </span>
              ) : (
                <span className="text-slate-500 flex items-center gap-0.5">
                  <Minus className="w-3.5 h-3.5" /> Steady volume
                </span>
              )
            ) : (
              <span className="text-slate-400 text-[11px]">
                {isLoading ? 'Loading...' : 'First tracked period'}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {analytics ? `Across ${analytics.focus.completedSessionsCount} completed blocks` : ''}
          </p>
        </Card>

        {/* 3. Habit Consistency */}
        <Card className="p-5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Habit Consistency
            </span>
            <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600">
              <Flame className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-2">
            {isLoading ? '—' : `${analytics?.habits.completionRate || 0}%`}
          </div>
          <div className="flex items-center gap-1.5 text-xs mt-2">
            {analytics?.comparison.hasPreviousData ? (
              analytics.comparison.habitRateDiff > 0 ? (
                <span className="text-emerald-600 font-semibold flex items-center gap-0.5">
                  <TrendingUp className="w-3.5 h-3.5" />
                  +{analytics.comparison.habitRateDiff}% vs prev
                </span>
              ) : analytics.comparison.habitRateDiff < 0 ? (
                <span className="text-slate-500 font-semibold flex items-center gap-0.5">
                  <TrendingDown className="w-3.5 h-3.5" />
                  {analytics.comparison.habitRateDiff}% vs prev
                </span>
              ) : (
                <span className="text-slate-500 flex items-center gap-0.5">
                  <Minus className="w-3.5 h-3.5" /> Consistent rhythm
                </span>
              )
            ) : (
              <span className="text-slate-400 text-[11px]">
                {isLoading ? 'Loading...' : 'First tracked period'}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {analytics
              ? `${analytics.habits.totalCompletions} / ${analytics.habits.scheduledOpportunities} scheduled check-ins`
              : ''}
          </p>
        </Card>

        {/* 4. Active Projects */}
        <Card className="p-5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Active Projects
            </span>
            <div className="p-1.5 rounded-lg bg-amber-50 text-amber-600">
              <FolderKanban className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-extrabold text-slate-900 mt-2">
            {isLoading ? '—' : analytics?.projects.activeCount || 0}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            <span className="font-semibold text-slate-800">
              {analytics?.projects.avgProgress || 0}%
            </span>{' '}
            average completion
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {analytics
              ? `${analytics.projects.updatedCount} active projects updated`
              : ''}
          </p>
        </Card>
      </div>

      {/* Daily Activity Rhythm Visualization */}
      <Card
        title="Weekly Daily Rhythm"
        subtitle="Day-by-day distribution of delivered tasks, focus minutes, and habit check-ins"
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2 pt-2">
          {(analytics?.dailyBreakdown || []).map((day) => {
            const isDayToday = day.date === getLocalDateString();
            return (
              <div
                key={day.date}
                className={`p-3 rounded-xl border text-center transition-all ${
                  isDayToday
                    ? 'bg-blue-50/60 border-blue-300 ring-1 ring-blue-400/50'
                    : 'bg-slate-50/70 border-slate-200/80'
                }`}
              >
                <div className="text-[11px] font-bold uppercase text-slate-500">
                  {day.dayName}
                </div>
                <div className="text-xs font-semibold text-slate-800 mt-0.5">
                  {day.date.split('-').slice(1).join('/')}
                </div>

                <div className="mt-3 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between text-slate-600 bg-white px-2 py-1 rounded-md border border-slate-100">
                    <span className="text-slate-400">Tasks:</span>
                    <span className="font-bold text-slate-800">{day.tasksCompleted}</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600 bg-white px-2 py-1 rounded-md border border-slate-100">
                    <span className="text-slate-400">Focus:</span>
                    <span className="font-bold text-purple-700">{day.focusMinutes}m</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600 bg-white px-2 py-1 rounded-md border border-slate-100">
                    <span className="text-slate-400">Habits:</span>
                    <span className="font-bold text-emerald-700">{day.habitsCompleted}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Detailed Domain Analytics: 2 Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Column 1: Task Analytics & Project Progress */}
        <div className="space-y-6">
          {/* Task Analytics Card */}
          <Card
            title="Task Performance Analytics"
            subtitle="Calculated strictly from real task records in MongoDB"
          >
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-[11px] text-slate-400 font-medium block">
                  Created in Period
                </span>
                <span className="text-xl font-bold text-slate-800">
                  {analytics?.tasks.createdCount || 0}
                </span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-[11px] text-slate-400 font-medium block">
                  Completed in Period
                </span>
                <span className="text-xl font-bold text-emerald-600">
                  {analytics?.tasks.completedCount || 0}
                </span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-[11px] text-slate-400 font-medium block">
                  Currently Pending
                </span>
                <span className="text-xl font-bold text-slate-700">
                  {analytics?.tasks.pendingCount || 0}
                </span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-[11px] text-slate-400 font-medium block">
                  Overdue Tasks
                </span>
                <span className="text-xl font-bold text-amber-600">
                  {analytics?.tasks.overdueCount || 0}
                </span>
              </div>
            </div>

            {/* Task completion rate bar */}
            <div>
              <div className="flex justify-between text-xs font-medium mb-1">
                <span className="text-slate-600">Period Task Delivery Rate</span>
                <span className="font-bold text-slate-900">
                  {analytics?.tasks.completionRate || 0}%
                </span>
              </div>
              <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                <div
                  className="bg-blue-600 h-2 rounded-full transition-all duration-300"
                  style={{ width: `${analytics?.tasks.completionRate || 0}%` }}
                />
              </div>
            </div>

            {/* Missing completion timestamp note if any */}
            {(analytics?.tasks.missingTimestampCount || 0) > 0 && (
              <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-start gap-2">
                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Note on Legacy Tasks: </span>
                  {analytics?.tasks.missingTimestampCount} completed task(s) in your workspace do
                  not have recorded completion timestamps. In adherence to strict accuracy, they are
                  not fabricated into this week's metrics.
                </div>
              </div>
            )}
          </Card>

          {/* Project Progress Card */}
          <Card
            title="Project Milestone Activity"
            subtitle="Active projects in MongoDB and progress tracking"
          >
            {analytics?.projects.projects.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">
                No active projects found.
              </p>
            ) : (
              <div className="space-y-4 pt-1">
                {analytics?.projects.projects.map((proj) => (
                  <div key={proj.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/50">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-bold text-slate-800">{proj.title}</span>
                      <div className="flex items-center gap-1.5">
                        {proj.updatedInPeriod && (
                          <Badge variant="accent" size="sm">
                            Updated
                          </Badge>
                        )}
                        <span className="font-mono font-semibold text-slate-700">
                          {proj.progress}%
                        </span>
                      </div>
                    </div>
                    <div className="w-full bg-slate-200/80 h-1.5 rounded-full overflow-hidden mt-2">
                      <div
                        className="bg-emerald-500 h-1.5 rounded-full"
                        style={{ width: `${proj.progress}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1.5">
                      {proj.completedTasks} / {proj.totalTasks} tasks completed
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Column 2: Focus Analytics & Habit Analytics */}
        <div className="space-y-6">
          {/* Focus Analytics Card */}
          <Card
            title="Deep Work & Focus Blocks"
            subtitle="Verified focus sessions recorded in MongoDB focus_sessions collection"
          >
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-[11px] text-slate-400 font-medium block">
                  Completed Blocks
                </span>
                <span className="text-xl font-bold text-slate-800">
                  {analytics?.focus.completedSessionsCount || 0}
                </span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-[11px] text-slate-400 font-medium block">
                  Avg Block Length
                </span>
                <span className="text-xl font-bold text-purple-600">
                  {analytics?.focus.avgSessionMinutes || 0}m
                </span>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3">
              <span className="text-xs font-semibold text-slate-700 block mb-2">
                Recent Completed Sessions in Period
              </span>
              {analytics?.focus.recentSessions.length === 0 ? (
                <p className="text-xs text-slate-400 py-3 text-center">
                  No focus sessions recorded in this review period.
                </p>
              ) : (
                <div className="space-y-2">
                  {analytics?.focus.recentSessions.slice(0, 4).map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between text-xs py-1.5 border-b border-slate-50"
                    >
                      <span className="text-slate-800 font-medium truncate max-w-[200px]">
                        {s.taskTitle || 'General Deep Work'}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-purple-700 font-semibold">
                          {s.durationMinutes}m
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {new Date(s.completedAt).toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                          })}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          {/* Habit Analytics Card */}
          <Card
            title="Fitness & Habits Performance"
            subtitle="Evaluated using active habit schedules and recorded check-ins"
          >
            <div className="space-y-3 pt-1">
              {analytics?.habits.habits.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">
                  No active habits during this period.
                </p>
              ) : (
                analytics?.habits.habits.map((h) => (
                  <div key={h.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/50">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <div>
                        <span className="font-bold text-slate-800">{h.name}</span>
                        <span className="text-[10px] text-slate-400 uppercase font-semibold ml-2">
                          {h.category}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-slate-700">{h.rate}%</span>
                    </div>

                    <div className="w-full bg-slate-200/80 h-1.5 rounded-full overflow-hidden mt-1.5">
                      <div
                        className="bg-emerald-500 h-1.5 rounded-full"
                        style={{ width: `${Math.min(100, h.rate)}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      {h.completedCount} / {h.targetCount} scheduled check-ins completed
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Personal Reflection & Next-Week Planning Form */}
      <div className="space-y-6 pt-2">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Personal Reflection & Planning
            </h2>
            <p className="text-xs text-slate-500">
              Record retrospective observations and set clear focus for the week ahead.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {saveStatus === 'saved' && (
              <Badge variant="success">
                <Check className="w-3 h-3 mr-1 text-emerald-600" />
                Saved to MongoDB
              </Badge>
            )}
            {saveStatus === 'error' && (
              <Badge variant="danger">
                <AlertCircle className="w-3 h-3 mr-1 text-rose-600" />
                {saveErrorMessage || 'Error saving'}
              </Badge>
            )}
            <button
              type="button"
              onClick={handleSaveReflection}
              disabled={saveStatus === 'saving'}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-xs font-semibold shadow-xs transition-all cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saveStatus === 'saving' ? 'Saving...' : 'Save Reflection'}</span>
            </button>
          </div>
        </div>

        {/* Section 10: Retrospective Prompts */}
        <Card
          title="Looking Back: Retrospective Prompts"
          subtitle="Celebrate accomplishments and identify adjustments without self-criticism"
        >
          <div className="space-y-4">
            <div>
              <label
                htmlFor="went-well-input"
                className="block text-xs font-semibold text-slate-800 mb-1"
              >
                What went well this week? What did you accomplish?
              </label>
              <textarea
                id="went-well-input"
                rows={3}
                value={wentWell}
                onChange={(e) => {
                  setWentWell(e.target.value);
                  setSaveStatus('idle');
                }}
                placeholder="e.g. Delivered key project milestone ahead of deadline, maintained calisthenics consistency on all 3 scheduled days..."
                className="w-full text-xs p-3 border border-slate-300 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-blue-500 bg-white"
              />
            </div>

            <div>
              <label
                htmlFor="challenges-input"
                className="block text-xs font-semibold text-slate-800 mb-1"
              >
                What felt difficult, interrupted momentum, or could be approached differently?
              </label>
              <textarea
                id="challenges-input"
                rows={3}
                value={challenges}
                onChange={(e) => {
                  setChallenges(e.target.value);
                  setSaveStatus('idle');
                }}
                placeholder="e.g. Underestimated task scope on Wednesday; planning smaller 25-minute deep work blocks to maintain focus."
                className="w-full text-xs p-3 border border-slate-300 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-blue-500 bg-white"
              />
            </div>
          </div>
        </Card>

        {/* Section 11: Looking Ahead & Next-Week Planning */}
        <Card
          title="Looking Ahead: Next Week's Intentions"
          subtitle="Establish absolute clarity on high-impact objectives before Monday begins"
        >
          <div className="space-y-4">
            {/* Main Priority */}
            <div>
              <label
                htmlFor="main-priority-input"
                className="block text-xs font-semibold text-slate-800 mb-1"
              >
                Single Main Priority for the Week ahead:
              </label>
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-blue-600 shrink-0" />
                <input
                  id="main-priority-input"
                  type="text"
                  value={nextWeekMainPriority}
                  onChange={(e) => {
                    setNextWeekMainPriority(e.target.value);
                    setSaveStatus('idle');
                  }}
                  placeholder="e.g. Complete Phase 5 implementation and verify MongoDB integration"
                  className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500 bg-white"
                />
              </div>
            </div>

            {/* Secondary Priorities */}
            <div>
              <span className="block text-xs font-semibold text-slate-800 mb-1.5">
                Up to Two Secondary Priorities:
              </span>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={nextWeekSecondary1}
                    onChange={(e) => {
                      setNextWeekSecondary1(e.target.value);
                      setSaveStatus('idle');
                    }}
                    placeholder="Secondary Priority 1 (e.g. Calisthenics mobility progression)"
                    className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500 bg-white"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={nextWeekSecondary2}
                    onChange={(e) => {
                      setNextWeekSecondary2(e.target.value);
                      setSaveStatus('idle');
                    }}
                    placeholder="Secondary Priority 2 (e.g. Clear backlog of unfiled reference notes)"
                    className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500 bg-white"
                  />
                </div>
              </div>
            </div>

            {/* One Small Improvement / Intention */}
            <div>
              <label
                htmlFor="small-improvement-input"
                className="block text-xs font-semibold text-slate-800 mb-1"
              >
                One Small Improvement or Personal Habit Intention:
              </label>
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-purple-600 shrink-0" />
                <input
                  id="small-improvement-input"
                  type="text"
                  value={nextWeekImprovement}
                  onChange={(e) => {
                    setNextWeekImprovement(e.target.value);
                    setSaveStatus('idle');
                  }}
                  placeholder="e.g. Take a 5-minute movement break between each focus session"
                  className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500 bg-white"
                />
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};
