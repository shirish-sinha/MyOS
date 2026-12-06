import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  Target,
  Play,
  Pause,
  RotateCcw,
  CheckCircle2,
  Clock,
  Sparkles,
  Flame,
  Calendar,
  AlertCircle,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import type { FocusGoal, FocusSession, FocusStats, Task } from '../types';
import {
  apiGetTasks,
  apiCreateFocusSession,
  apiUpdateFocusSession,
  apiGetFocusSessions,
  apiGetFocusStats,
} from '../services/api';

interface FocusModePageProps {
  goal: FocusGoal | null;
}

type TimerStatus = 'idle' | 'running' | 'paused' | 'completed';

const DURATION_PRESETS = [15, 25, 30, 45, 60, 90];

/**
 * Synthesizes a gentle two-tone completion chime using Web Audio API.
 * Never throws errors and requires zero external assets.
 */
function playCompletionChime(): void {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(523.25, now); // C5
    gain1.gain.setValueAtTime(0.2, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.5);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(783.99, now + 0.22); // G5
    gain2.gain.setValueAtTime(0.25, now + 0.22);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.22);
    osc2.stop(now + 0.85);
  } catch {
    // Sound is optional; browser autoplay policy may silence it without failing
  }
}

export const FocusModePage: React.FC<FocusModePageProps> = ({ goal }) => {
  const [selectedDuration, setSelectedDuration] = useState<number>(25);
  const [customMinutes, setCustomMinutes] = useState<string>('');
  const [useCustom, setUseCustom] = useState<boolean>(false);
  const [customError, setCustomError] = useState<string>('');

  const [tasks, setTasks] = useState<Task[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [timerStatus, setTimerStatus] = useState<TimerStatus>('idle');
  const [remainingMs, setRemainingMs] = useState<number>(25 * 60 * 1000);
  const [endTime, setEndTime] = useState<number | null>(null);
  const [sessionId, setSessionId] = useState<string>('');
  const [activeSessionDurationMs, setActiveSessionDurationMs] = useState<number>(25 * 60 * 1000);

  // Statistics and historical sessions from MongoDB
  const [stats, setStats] = useState<FocusStats>({
    totalCompletedSessions: 0,
    totalFocusMinutes: 0,
    todayCompletedSessions: 0,
    todayFocusMinutes: 0,
    averageDurationMinutes: 0,
  });
  const [completedSessions, setCompletedSessions] = useState<FocusSession[]>([]);
  const [isLoadingStats, setIsLoadingStats] = useState<boolean>(true);

  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  const stopInterval = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  };

  // Helper to load focus statistics and history from MongoDB
  const loadStatsAndHistory = useCallback(async () => {
    try {
      setIsLoadingStats(true);
      const [statsData, sessionsData] = await Promise.all([
        apiGetFocusStats().catch(() => ({
          totalCompletedSessions: 0,
          totalFocusMinutes: 0,
          todayCompletedSessions: 0,
          todayFocusMinutes: 0,
          averageDurationMinutes: 0,
        })),
        apiGetFocusSessions().catch(() => []),
      ]);

      setStats(statsData);
      setCompletedSessions(
        sessionsData.filter((s: FocusSession) => s.status === 'completed').slice(0, 8)
      );
    } catch (err) {
      console.warn('Failed to load focus statistics:', err);
    } finally {
      setIsLoadingStats(false);
    }
  }, []);

  // Compute the validated duration in minutes
  const getEffectiveMinutes = useCallback((): number => {
    if (useCustom) {
      const parsed = parseInt(customMinutes, 10);
      if (isNaN(parsed) || parsed < 1) return 1;
      if (parsed > 180) return 180;
      return parsed;
    }
    return selectedDuration;
  }, [useCustom, customMinutes, selectedDuration]);

  // Tick function based on exact timestamp comparison
  const startTick = useCallback(
    (targetTime: number, currentSessionId: string, totalDurationMs: number) => {
      stopInterval();
      intervalRef.current = setInterval(() => {
        const now = Date.now();
        const diff = targetTime - now;

        if (diff <= 0) {
          stopInterval();
          setRemainingMs(0);
          setTimerStatus('completed');
          playCompletionChime();

          if (currentSessionId) {
            apiUpdateFocusSession(currentSessionId, {
              status: 'completed',
              completedAt: new Date().toISOString(),
              actualDurationMs: totalDurationMs,
            })
              .then(() => loadStatsAndHistory())
              .catch((err) => console.error('Failed to complete session on server:', err));
          }
        } else {
          setRemainingMs(diff);
        }
      }, 250);
    },
    [loadStatsAndHistory]
  );

  // Load initial tasks, restore any active/paused session, and fetch statistics
  useEffect(() => {
    // 1. Fetch tasks
    apiGetTasks()
      .then((t) => setTasks(t))
      .catch(() => setTasks([]));

    // 2. Fetch statistics
    loadStatsAndHistory();

    // 3. Restore running or paused session from MongoDB
    apiGetFocusSessions()
      .then((sessions: FocusSession[]) => {
        const active = sessions.find((s) => s.status === 'running' || s.status === 'paused');
        if (active) {
          setSessionId(active.id);
          setSelectedTaskId(active.taskId || '');
          setActiveSessionDurationMs(active.durationMs);

          if (active.status === 'running') {
            const end = new Date(active.endTime).getTime();
            const now = Date.now();
            const diff = end - now;

            if (diff > 0) {
              setTimerStatus('running');
              setEndTime(end);
              setRemainingMs(diff);
              startTick(end, active.id, active.durationMs);
            } else {
              // Timer completed while the user was away
              setTimerStatus('completed');
              setRemainingMs(0);
              apiUpdateFocusSession(active.id, {
                status: 'completed',
                completedAt: new Date().toISOString(),
                actualDurationMs: active.durationMs,
              })
                .then(() => loadStatsAndHistory())
                .catch(() => {});
            }
          } else if (active.status === 'paused') {
            setTimerStatus('paused');
            const remaining =
              typeof active.remainingMs === 'number' && active.remainingMs > 0
                ? active.remainingMs
                : active.durationMs;
            setRemainingMs(remaining);
          }
        }
      })
      .catch((err) => console.warn('Could not restore active session:', err));

    return () => {
      stopInterval();
    };
  }, [loadStatsAndHistory, startTick]);

  // Synchronize remainingMs when idle and user changes preset or custom duration
  useEffect(() => {
    if (timerStatus === 'idle') {
      const minutes = getEffectiveMinutes();
      const ms = minutes * 60 * 1000;
      setRemainingMs(ms);
      setActiveSessionDurationMs(ms);
    }
  }, [selectedDuration, useCustom, customMinutes, timerStatus, getEffectiveMinutes]);

  // Handle custom minutes input validation
  const handleCustomMinutesChange = (val: string) => {
    setCustomMinutes(val);
    const parsed = parseInt(val, 10);
    if (val === '') {
      setCustomError('Please enter a duration');
    } else if (isNaN(parsed) || parsed < 1) {
      setCustomError('Duration must be at least 1 minute');
    } else if (parsed > 180) {
      setCustomError('Duration cannot exceed 180 minutes');
    } else {
      setCustomError('');
    }
  };

  // Timer Action Handlers
  const handleStart = async () => {
    if (timerStatus !== 'idle') return;
    if (useCustom && customError) return;

    const minutes = getEffectiveMinutes();
    const durationMs = minutes * 60 * 1000;
    const matchedTask = tasks.find((t) => t.id === selectedTaskId);

    try {
      const session = await apiCreateFocusSession({
        durationMs,
        taskId: selectedTaskId || null,
        taskTitle: matchedTask ? matchedTask.title : null,
      });

      const now = Date.now();
      const targetEndTime = now + durationMs;

      setSessionId(session.id);
      setActiveSessionDurationMs(durationMs);
      setEndTime(targetEndTime);
      setRemainingMs(durationMs);
      setTimerStatus('running');

      startTick(targetEndTime, session.id, durationMs);
    } catch (e) {
      console.error('Failed to start focus session in MongoDB:', e);
    }
  };

  const handlePause = async () => {
    if (timerStatus !== 'running') return;
    stopInterval();

    const remaining = Math.max(0, (endTime ?? Date.now()) - Date.now());
    setRemainingMs(remaining);
    setTimerStatus('paused');

    if (sessionId) {
      await apiUpdateFocusSession(sessionId, {
        status: 'paused',
        pausedAt: new Date().toISOString(),
        remainingMs: remaining,
      }).catch((err) => console.error('Failed to pause focus session:', err));
    }
  };

  const handleResume = async () => {
    if (timerStatus !== 'paused') return;

    const newTargetEndTime = Date.now() + remainingMs;
    setEndTime(newTargetEndTime);
    setTimerStatus('running');

    startTick(newTargetEndTime, sessionId, activeSessionDurationMs);

    if (sessionId) {
      await apiUpdateFocusSession(sessionId, {
        status: 'running',
        resumedAt: new Date().toISOString(),
        endTime: new Date(newTargetEndTime).toISOString(),
      }).catch((err) => console.error('Failed to resume focus session:', err));
    }
  };

  const handleReset = async () => {
    stopInterval();

    const currentSessionId = sessionId;
    const initialMs = getEffectiveMinutes() * 60 * 1000;

    setTimerStatus('idle');
    setRemainingMs(initialMs);
    setEndTime(null);
    setSessionId('');

    if (currentSessionId) {
      // Mark session as cancelled so it does not count as completed
      await apiUpdateFocusSession(currentSessionId, {
        status: 'cancelled',
        updatedAt: new Date().toISOString(),
      }).catch((err) => console.error('Failed to cancel focus session:', err));

      loadStatsAndHistory();
    }
  };

  const formatTime = (ms: number) => {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(totalSec / 60)
      .toString()
      .padStart(2, '0');
    const seconds = (totalSec % 60).toString().padStart(2, '0');
    return `${minutes}:${seconds}`;
  };

  const selectedTask = tasks.find((t) => t.id === selectedTaskId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Focus Mode"
        description="Distraction-free deep work and time blocking with persistent tracking."
        badge={
          timerStatus === 'running' ? (
            <Badge variant="accent" className="animate-pulse">
              ● In Progress
            </Badge>
          ) : timerStatus === 'paused' ? (
            <Badge variant="warning">❚❚ Paused</Badge>
          ) : timerStatus === 'completed' ? (
            <Badge variant="success">✓ Completed</Badge>
          ) : (
            <Badge variant="neutral">Ready</Badge>
          )
        }
      />

      {/* Main Focus Timer Card */}
      <div className="max-w-2xl mx-auto">
        <Card className="text-center py-8 relative overflow-hidden">
          {/* Subtle status top indicator */}
          <div
            className={`absolute top-0 left-0 right-0 h-1 transition-colors duration-300 ${
              timerStatus === 'running'
                ? 'bg-blue-600'
                : timerStatus === 'paused'
                ? 'bg-amber-500'
                : timerStatus === 'completed'
                ? 'bg-emerald-500'
                : 'bg-slate-200'
            }`}
          />

          <div
            className={`inline-flex p-3 rounded-full mb-4 transition-colors ${
              timerStatus === 'running'
                ? 'bg-blue-100 text-blue-700'
                : timerStatus === 'paused'
                ? 'bg-amber-100 text-amber-700'
                : timerStatus === 'completed'
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-blue-50 text-blue-600'
            }`}
          >
            {timerStatus === 'completed' ? (
              <CheckCircle2 className="w-8 h-8" />
            ) : (
              <Target className="w-8 h-8" />
            )}
          </div>

          <h2 className="text-lg font-bold text-slate-900">
            {selectedTask
              ? selectedTask.title
              : goal?.title || 'Distraction-Free Deep Work'}
          </h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto mt-1 mb-6">
            {selectedTask
              ? `Linked task in ${selectedTask.projectName || 'Active Tasks'}`
              : goal?.subtitle || 'Focus on your highest priority objective without interruption.'}
          </p>

          {/* Duration Selector (editable only when idle) */}
          <div className="mb-6">
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-2.5">
              Select Session Duration
            </div>
            <div className="flex flex-wrap gap-2 justify-center items-center">
              {DURATION_PRESETS.map((min) => {
                const isSelected = !useCustom && selectedDuration === min;
                return (
                  <button
                    key={min}
                    type="button"
                    onClick={() => {
                      setUseCustom(false);
                      setSelectedDuration(min);
                      setCustomError('');
                    }}
                    disabled={timerStatus !== 'idle'}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                      isSelected
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed'
                    }`}
                  >
                    {min} min
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setUseCustom(true);
                  if (!customMinutes) setCustomMinutes('50');
                }}
                disabled={timerStatus !== 'idle'}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  useCustom
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed'
                }`}
              >
                Custom
              </button>

              {useCustom && (
                <div className="inline-flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={customMinutes}
                    onChange={(e) => handleCustomMinutesChange(e.target.value)}
                    disabled={timerStatus !== 'idle'}
                    placeholder="Min"
                    className="w-16 px-2.5 py-1 text-xs border border-slate-300 rounded-lg text-center font-mono focus:outline-hidden focus:ring-2 focus:ring-blue-500 disabled:bg-slate-100"
                  />
                  <span className="text-xs text-slate-500">min</span>
                </div>
              )}
            </div>

            {useCustom && customError && (
              <p className="text-[11px] text-rose-500 mt-1.5 flex items-center justify-center gap-1">
                <AlertCircle className="w-3 h-3" />
                {customError}
              </p>
            )}
          </div>

          {/* Task Association Selector */}
          <div className="max-w-md mx-auto mb-6 px-4">
            <label
              htmlFor="task-association-select"
              className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5 text-left"
            >
              Link to Existing Task (Optional)
            </label>
            <select
              id="task-association-select"
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              disabled={timerStatus !== 'idle'}
              className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white text-slate-800 shadow-2xs focus:outline-hidden focus:ring-2 focus:ring-blue-500 disabled:bg-slate-50 disabled:text-slate-500"
            >
              <option value="">None (General Deep Work Session)</option>
              {tasks
                .filter((t) => !t.completed || t.id === selectedTaskId)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.projectName ? `[${t.projectName}] ` : ''}
                    {t.title}
                  </option>
                ))}
            </select>
          </div>

          {/* Timer Countdown Display */}
          <div className="my-4">
            <div
              className={`text-6xl font-mono font-bold tracking-tight transition-colors ${
                timerStatus === 'running'
                  ? 'text-blue-600'
                  : timerStatus === 'paused'
                  ? 'text-amber-600'
                  : timerStatus === 'completed'
                  ? 'text-emerald-600'
                  : 'text-slate-800'
              }`}
            >
              {formatTime(remainingMs)}
            </div>
            <p className="text-xs font-medium text-slate-500 mt-2">
              {timerStatus === 'running' && 'Session active • Countdown synchronizing with server'}
              {timerStatus === 'paused' && 'Session paused • Resume whenever you are ready'}
              {timerStatus === 'completed' && '🎉 Focus session completed! Great deep work.'}
              {timerStatus === 'idle' &&
                `Ready to focus for ${getEffectiveMinutes()} minutes`}
            </p>
          </div>

          {/* Timer Controls */}
          <div className="flex items-center justify-center gap-3 mt-6">
            {timerStatus === 'idle' && (
              <button
                type="button"
                onClick={handleStart}
                disabled={useCustom && Boolean(customError)}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-blue-600 text-white text-xs font-semibold shadow-xs hover:bg-blue-700 active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Start Session</span>
              </button>
            )}

            {timerStatus === 'running' && (
              <button
                type="button"
                onClick={handlePause}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-amber-500 text-white text-xs font-semibold shadow-xs hover:bg-amber-600 active:scale-95 transition-all cursor-pointer"
              >
                <Pause className="w-4 h-4 fill-current" />
                <span>Pause</span>
              </button>
            )}

            {timerStatus === 'paused' && (
              <button
                type="button"
                onClick={handleResume}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold shadow-xs hover:bg-emerald-700 active:scale-95 transition-all cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Resume</span>
              </button>
            )}

            {(timerStatus === 'running' ||
              timerStatus === 'paused' ||
              timerStatus === 'completed') && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-medium hover:bg-slate-200 active:scale-95 transition-all cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{timerStatus === 'completed' ? 'New Session' : 'Reset'}</span>
              </button>
            )}
          </div>
        </Card>
      </div>

      {/* Real Focus Statistics Grid (MongoDB Single Source of Truth) */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 tracking-tight">
              Focus Statistics
            </h3>
            <p className="text-xs text-slate-500">
              Aggregated from completed focus sessions recorded in MongoDB.
            </p>
          </div>
          <Badge variant="neutral">
            <Sparkles className="w-3 h-3 mr-1 text-blue-600" />
            Live DB Records
          </Badge>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <Card className="p-4">
            <div className="flex items-center gap-2 text-slate-500 text-xs font-medium mb-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
              <span>Completed</span>
            </div>
            <div className="text-2xl font-bold text-slate-900">
              {isLoadingStats ? '—' : stats.totalCompletedSessions}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">Total sessions</p>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2 text-slate-500 text-xs font-medium mb-1">
              <Flame className="w-3.5 h-3.5 text-amber-500" />
              <span>Deep Work Time</span>
            </div>
            <div className="text-2xl font-bold text-slate-900">
              {isLoadingStats
                ? '—'
                : stats.totalFocusMinutes >= 60
                ? `${Math.floor(stats.totalFocusMinutes / 60)}h ${stats.totalFocusMinutes % 60}m`
                : `${stats.totalFocusMinutes}m`}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">All-time focus</p>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2 text-slate-500 text-xs font-medium mb-1">
              <Calendar className="w-3.5 h-3.5 text-emerald-600" />
              <span>Today</span>
            </div>
            <div className="text-2xl font-bold text-slate-900">
              {isLoadingStats ? '—' : `${stats.todayFocusMinutes}m`}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {stats.todayCompletedSessions} session{stats.todayCompletedSessions === 1 ? '' : 's'} today
            </p>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2 text-slate-500 text-xs font-medium mb-1">
              <Clock className="w-3.5 h-3.5 text-purple-600" />
              <span>Average Length</span>
            </div>
            <div className="text-2xl font-bold text-slate-900">
              {isLoadingStats
                ? '—'
                : stats.averageDurationMinutes > 0
                ? `${stats.averageDurationMinutes}m`
                : '—'}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">Per block</p>
          </Card>
        </div>

        {/* Recent Focus Sessions History */}
        <Card title="Recent Completed Sessions" subtitle="Verified MongoDB focus records">
          {completedSessions.length === 0 ? (
            <div className="text-center py-6 text-slate-400 text-xs">
              No completed focus sessions recorded yet. Start a session above to begin your deep work log.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {completedSessions.map((s) => {
                const date = new Date(s.completedAt || s.createdAt);
                const formattedDate = date.toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                });
                const formattedTime = date.toLocaleTimeString(undefined, {
                  hour: '2-digit',
                  minute: '2-digit',
                });

                return (
                  <div
                    key={s.id}
                    className="py-3 flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-1.5 rounded-full bg-emerald-50 text-emerald-600">
                        <CheckCircle2 className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-semibold text-slate-800">
                          {s.taskTitle || 'General Deep Work'}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {formattedDate} at {formattedTime}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-mono font-medium text-slate-700">
                        {Math.round((s.actualDurationMs || s.durationMs) / 60000)} min
                      </span>
                      <Badge variant="success" size="sm">
                        Completed
                      </Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
