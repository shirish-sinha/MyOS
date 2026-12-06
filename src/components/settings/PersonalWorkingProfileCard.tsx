import React, { useState, useEffect } from 'react';
import {
  Brain,
  CheckCircle2,
  AlertCircle,
  Save,
  RotateCcw,
  Plus,
  Trash2,
  Check,
  X,
} from 'lucide-react';
import { Card } from '../common/Card';
import { ConfirmDialog } from '../common/ConfirmDialog';
import type {
  WorkingProfile,
  WorkingPreferences,
  ProductivityDifficulties,
  PlanningPreferences,
  AssistancePreferences,
} from '../../types';
import {
  apiGetPersonalProfile,
  apiInitPersonalProfile,
  apiUpdateProfileSection,
  apiAddProfileObservation,
  apiUpdateProfileObservation,
  apiDeleteProfileObservation,
  apiResetPersonalProfile,
  apiUpdateConversationalMemory,
  apiDeleteConversationalMemory,
} from '../../services/api';

const AVAILABLE_DIFFICULTIES = [
  { id: 'task-initiation', label: 'Starting tasks (Task Initiation)' },
  { id: 'task-breakdown', label: 'Breaking large tasks down' },
  { id: 'maintaining-focus', label: 'Maintaining focus / Attention drift' },
  { id: 'task-switching', label: 'Switching between contexts' },
  { id: 'time-estimation', label: 'Estimating how long tasks take' },
  { id: 'overwhelm', label: 'Overwhelm when facing many items' },
  { id: 'consistency', label: 'Day-to-day routine consistency' },
  { id: 'returning-after-interruptions', label: 'Returning to work after interruptions' },
];

export const PersonalWorkingProfileCard: React.FC = () => {
  const [profile, setProfile] = useState<WorkingProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);

  // Editable sections local state
  const [workingPrefs, setWorkingPrefs] = useState<WorkingPreferences>({});
  const [difficulties, setDifficulties] = useState<ProductivityDifficulties>({
    selectedDifficulties: [],
    description: '',
  });
  const [planningPrefs, setPlanningPrefs] = useState<PlanningPreferences>({});
  const [assistancePrefs, setAssistancePrefs] = useState<AssistancePreferences>({});

  // Active saving states
  const [isSavingSection, setIsSavingSection] = useState<Record<string, boolean>>({});
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);
  const [newObsText, setNewObsText] = useState<string>('');
  const [newObsSource, setNewObsSource] = useState<string>('');
  const [newObsConfidence, setNewObsConfidence] = useState<'low' | 'medium' | 'high'>('medium');
  const [isAddingObs, setIsAddingObs] = useState<boolean>(false);

  // Conversational Memories (Phase 6.2.2)
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editingMemText, setEditingMemText] = useState<string>('');

  // Load profile from MongoDB
  const loadProfile = async () => {
    try {
      setIsLoading(true);
      setLoadError(null);
      let data = await apiGetPersonalProfile();
      if (!data) {
        // Initialize empty profile container on first visit
        data = await apiInitPersonalProfile();
      }
      setProfile(data);
      setWorkingPrefs(data.workingPreferences || {});
      setDifficulties(data.productivityDifficulties || { selectedDifficulties: [], description: '' });
      setPlanningPrefs(data.planningPreferences || {});
      setAssistancePrefs(data.assistancePreferences || {});
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setLoadError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, []);

  const triggerFeedback = (msg: string) => {
    setSaveSuccessMsg(msg);
    setTimeout(() => setSaveSuccessMsg(null), 3500);
  };

  const handleSaveWorkingPrefs = async () => {
    try {
      setIsSavingSection((prev) => ({ ...prev, workingPreferences: true }));
      const updated = await apiUpdateProfileSection('workingPreferences', workingPrefs);
      setProfile(updated);
      triggerFeedback('Working preferences saved to MongoDB.');
    } catch (err: unknown) {
      alert(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsSavingSection((prev) => ({ ...prev, workingPreferences: false }));
    }
  };

  const handleToggleDifficulty = (diffId: string) => {
    setDifficulties((prev) => {
      const exists = prev.selectedDifficulties.includes(diffId);
      const nextList = exists
        ? prev.selectedDifficulties.filter((id) => id !== diffId)
        : [...prev.selectedDifficulties, diffId];
      return { ...prev, selectedDifficulties: nextList };
    });
  };

  const handleSaveDifficulties = async () => {
    try {
      setIsSavingSection((prev) => ({ ...prev, difficulties: true }));
      const updated = await apiUpdateProfileSection('productivityDifficulties', difficulties);
      setProfile(updated);
      triggerFeedback('Productivity accommodations saved to MongoDB.');
    } catch (err: unknown) {
      alert(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsSavingSection((prev) => ({ ...prev, difficulties: false }));
    }
  };

  const handleSavePlanningPrefs = async () => {
    try {
      setIsSavingSection((prev) => ({ ...prev, planningPreferences: true }));
      const updated = await apiUpdateProfileSection('planningPreferences', planningPrefs);
      setProfile(updated);
      triggerFeedback('Planning preferences saved to MongoDB.');
    } catch (err: unknown) {
      alert(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsSavingSection((prev) => ({ ...prev, planningPreferences: false }));
    }
  };

  const handleSaveAssistancePrefs = async () => {
    try {
      setIsSavingSection((prev) => ({ ...prev, assistancePreferences: true }));
      const updated = await apiUpdateProfileSection('assistancePreferences', assistancePrefs);
      setProfile(updated);
      triggerFeedback('Assistance preferences saved to MongoDB.');
    } catch (err: unknown) {
      alert(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsSavingSection((prev) => ({ ...prev, assistancePreferences: false }));
    }
  };

  const handleAddObservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newObsText.trim()) return;
    try {
      setIsAddingObs(true);
      const updated = await apiAddProfileObservation(newObsText, newObsSource, newObsConfidence);
      setProfile(updated);
      setNewObsText('');
      setNewObsSource('');
      triggerFeedback('Observation added (marked as Suggested).');
    } catch (err: unknown) {
      alert(`Failed to add observation: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsAddingObs(false);
    }
  };

  const handleUpdateObservationStatus = async (obsId: string, status: 'confirmed' | 'rejected') => {
    try {
      const updated = await apiUpdateProfileObservation(obsId, { status });
      setProfile(updated);
      triggerFeedback(`Observation marked as ${status}.`);
    } catch (err: unknown) {
      alert(`Failed to update observation: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDeleteObservation = async (obsId: string) => {
    try {
      const updated = await apiDeleteProfileObservation(obsId);
      setProfile(updated);
      triggerFeedback('Observation removed.');
    } catch (err: unknown) {
      alert(`Failed to delete observation: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleUpdateMemoryStatus = async (memId: string, status: 'confirmed' | 'rejected') => {
    try {
      const updated = await apiUpdateConversationalMemory(memId, { status });
      setProfile(updated);
      triggerFeedback(`Conversational memory marked as ${status}.`);
    } catch (err: unknown) {
      alert(`Failed to update memory: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSaveMemoryEdit = async (memId: string) => {
    if (!editingMemText.trim()) return;
    try {
      const updated = await apiUpdateConversationalMemory(memId, { memoryText: editingMemText.trim() });
      setProfile(updated);
      setEditingMemId(null);
      setEditingMemText('');
      triggerFeedback('Conversational memory updated.');
    } catch (err: unknown) {
      alert(`Failed to edit memory: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDeleteMemory = async (memId: string) => {
    try {
      const updated = await apiDeleteConversationalMemory(memId);
      setProfile(updated);
      triggerFeedback('Conversational memory removed.');
    } catch (err: unknown) {
      alert(`Failed to delete memory: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleResetProfile = async () => {
    try {
      const reset = await apiResetPersonalProfile();
      setProfile(reset);
      setWorkingPrefs({});
      setDifficulties({ selectedDifficulties: [], description: '' });
      setPlanningPrefs({});
      setAssistancePrefs({});
      setShowResetConfirm(false);
      triggerFeedback('Personal profile preferences have been reset.');
    } catch (err: unknown) {
      alert(`Failed to reset profile: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  if (isLoading) {
    return (
      <Card title="Personal Working Profile" subtitle="Loading preferences from MongoDB...">
        <div className="p-8 text-center text-xs text-slate-500">
          Loading personal profile...
        </div>
      </Card>
    );
  }

  if (loadError) {
    return (
      <Card title="Personal Working Profile" subtitle="Preferences & Accommodations">
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between text-xs text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>Could not load profile from MongoDB: {loadError}</span>
          </div>
          <button
            type="button"
            onClick={loadProfile}
            className="px-3 py-1 bg-white border border-rose-300 text-rose-800 rounded-lg font-medium hover:bg-rose-100 transition-colors"
          >
            Retry
          </button>
        </div>
      </Card>
    );
  }

  return (
    <Card
      title="Personal Working Profile"
      subtitle="Define your individual rhythms, planning style, and ADHD accommodations for LifeOS Intelligence"
      headerAction={
        <button
          type="button"
          onClick={() => setShowResetConfirm(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-600 hover:text-rose-700 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 rounded-lg font-medium transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Profile</span>
        </button>
      }
    >
      <div className="space-y-6 text-xs text-slate-700">
        {saveSuccessMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 font-medium flex items-center gap-2 animate-in fade-in duration-150">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{saveSuccessMsg}</span>
          </div>
        )}

        <div className="p-3.5 bg-blue-50/60 border border-blue-200 rounded-xl text-blue-900 leading-relaxed">
          <div className="flex items-start gap-2.5">
            <Brain className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-blue-950">How this works with your local AI:</p>
              <p className="mt-0.5 text-blue-800 text-[11px]">
                Your confirmed preferences are injected directly into LifeOS Intelligence requests so the assistant communicates and plans according to your personal needs. No data leaves your machine, and only user-approved items are treated as confirmed facts.
              </p>
            </div>
          </div>
        </div>

        {/* SECTION A: WORKING PREFERENCES */}
        <div className="p-4 border border-slate-200/90 rounded-xl bg-slate-50/40 space-y-3.5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
            <div>
              <h4 className="font-bold text-slate-900 text-xs">Section A: Working Preferences</h4>
              <p className="text-[11px] text-slate-500">Your core working session preferences</p>
            </div>
            <button
              type="button"
              onClick={handleSaveWorkingPrefs}
              disabled={isSavingSection.workingPreferences}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg font-semibold transition-colors cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSavingSection.workingPreferences ? 'Saving...' : 'Save Section'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-semibold text-slate-800 mb-1">Planning Style</label>
              <select
                value={workingPrefs.planningStyle || ''}
                onChange={(e) => setWorkingPrefs((prev) => ({ ...prev, planningStyle: e.target.value }))}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="">Not specified (Empty)</option>
                <option value="time-blocking">Time-blocking (Dedicated scheduled blocks)</option>
                <option value="top-3-priorities">Top 3 Priorities (Focus strictly on high impact)</option>
                <option value="energy-based">Energy-based (Tackle tasks based on current energy)</option>
                <option value="flexible-list">Flexible list (No rigid hourly schedules)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Task Breakdown Size</label>
              <select
                value={workingPrefs.taskBreakdownSize || ''}
                onChange={(e) => setWorkingPrefs((prev) => ({ ...prev, taskBreakdownSize: e.target.value }))}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="">Not specified (Empty)</option>
                <option value="micro (2-5m)">Micro-steps (2 to 5 min tiny frictionless actions)</option>
                <option value="small (10-15m)">Small blocks (10 to 15 min manageable chunks)</option>
                <option value="standard (25m)">Standard (25 min pomodoro blocks)</option>
                <option value="milestones-only">Milestones only (High-level goals)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Preferred Focus Session Block</label>
              <select
                value={workingPrefs.focusDurationMinutes || ''}
                onChange={(e) =>
                  setWorkingPrefs((prev) => ({
                    ...prev,
                    focusDurationMinutes: e.target.value ? Number(e.target.value) : undefined,
                  }))
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="">Not specified (Default: 25m)</option>
                <option value="15">15 minutes (Low friction)</option>
                <option value="25">25 minutes (Standard Pomodoro)</option>
                <option value="30">30 minutes</option>
                <option value="45">45 minutes (Deep Work)</option>
                <option value="60">60 minutes</option>
                <option value="90">90 minutes (Ultradian Rhythm)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Break Style</label>
              <select
                value={workingPrefs.breakStyle || ''}
                onChange={(e) => setWorkingPrefs((prev) => ({ ...prev, breakStyle: e.target.value }))}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="">Not specified (Empty)</option>
                <option value="movement">Physical movement (Stretching, walking)</option>
                <option value="complete-disengagement">Complete disengagement (Step away from screens)</option>
                <option value="short-pause">Short pause (Drink water, breathe)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Communication Style</label>
              <select
                value={workingPrefs.communicationStyle || ''}
                onChange={(e) => setWorkingPrefs((prev) => ({ ...prev, communicationStyle: e.target.value }))}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="">Not specified (Default: Supportive & Concise)</option>
                <option value="concise">Concise & Direct (Minimal prose, bullet points)</option>
                <option value="supportive">Supportive & Encouraging (Momentum-focused)</option>
                <option value="coaching">Socratic / Coaching (Ask questions to guide thinking)</option>
                <option value="analytical">Analytical (Data-driven and structured)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Preferred Level of Guidance</label>
              <select
                value={workingPrefs.guidanceLevel || ''}
                onChange={(e) => setWorkingPrefs((prev) => ({ ...prev, guidanceLevel: e.target.value }))}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="">Not specified (Empty)</option>
                <option value="high (step-by-step)">High (Walk me step-by-step through execution)</option>
                <option value="medium (guided options)">Medium (Give me 2-3 clear options to choose from)</option>
                <option value="low (autonomous suggestions)">Low (Provide the big picture and let me execute)</option>
              </select>
            </div>
          </div>
        </div>

        {/* SECTION B: PRODUCTIVITY DIFFICULTIES & ACCOMMODATIONS */}
        <div className="p-4 border border-slate-200/90 rounded-xl bg-slate-50/40 space-y-3.5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
            <div>
              <h4 className="font-bold text-slate-900 text-xs">Section B: Productivity Difficulties & Accommodations</h4>
              <p className="text-[11px] text-slate-500">Areas where you appreciate gentle support and low-friction assistance</p>
            </div>
            <button
              type="button"
              onClick={handleSaveDifficulties}
              disabled={isSavingSection.difficulties}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg font-semibold transition-colors cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSavingSection.difficulties ? 'Saving...' : 'Save Section'}</span>
            </button>
          </div>

          <div>
            <span className="block font-semibold text-slate-800 mb-2">Select any challenges that frequently apply:</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {AVAILABLE_DIFFICULTIES.map((d) => {
                const isSelected = difficulties.selectedDifficulties.includes(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => handleToggleDifficulty(d.id)}
                    className={`p-2.5 rounded-lg border text-left flex items-center justify-between transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50 border-blue-300 text-blue-900 font-medium'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <span>{d.label}</span>
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ml-2 ${
                        isSelected ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 bg-white'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-800 mb-1">
              Personal Context or Specific Triggers (Optional):
            </label>
            <textarea
              rows={2}
              value={difficulties.description || ''}
              onChange={(e) => setDifficulties((prev) => ({ ...prev, description: e.target.value }))}
              placeholder="e.g. When I have more than 5 tasks planned, I freeze. Starting is much harder after 2pm."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-800 placeholder-slate-400"
            />
          </div>
        </div>

        {/* SECTION C: PLANNING PREFERENCES */}
        <div className="p-4 border border-slate-200/90 rounded-xl bg-slate-50/40 space-y-3.5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
            <div>
              <h4 className="font-bold text-slate-900 text-xs">Section C: Planning Preferences</h4>
              <p className="text-[11px] text-slate-500">How you want daily and weekly schedules structured</p>
            </div>
            <button
              type="button"
              onClick={handleSavePlanningPrefs}
              disabled={isSavingSection.planningPreferences}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg font-semibold transition-colors cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSavingSection.planningPreferences ? 'Saving...' : 'Save Section'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-semibold text-slate-800 mb-1">Flexibility vs Structure</label>
              <select
                value={planningPrefs.flexibleVsStructured || ''}
                onChange={(e) => setPlanningPrefs((prev) => ({ ...prev, flexibleVsStructured: e.target.value }))}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="">Not specified (Empty)</option>
                <option value="flexible">Flexible (Prioritize agility, don't lock hourly slots)</option>
                <option value="structured">Structured (Clear sequential milestones and times)</option>
                <option value="hybrid">Hybrid (1 fixed anchor, remaining items flexible)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Suggested Priorities Limit</label>
              <select
                value={planningPrefs.suggestedPrioritiesCount || ''}
                onChange={(e) =>
                  setPlanningPrefs((prev) => ({
                    ...prev,
                    suggestedPrioritiesCount: e.target.value ? Number(e.target.value) : undefined,
                  }))
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="">Not specified (Default: 3)</option>
                <option value="1">Strictly 1 main priority (Zero clutter)</option>
                <option value="3">Top 3 priorities (Recommended)</option>
                <option value="5">Up to 5 priorities</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Handling Unfinished Tasks</label>
              <select
                value={planningPrefs.unfinishedTasksHandling || ''}
                onChange={(e) => setPlanningPrefs((prev) => ({ ...prev, unfinishedTasksHandling: e.target.value }))}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="">Not specified (Empty)</option>
                <option value="no-guilt-rollover">No-guilt rollover (Move to tomorrow with clean slate)</option>
                <option value="review-first">Review first (Ask me whether it is still relevant)</option>
                <option value="return-to-backlog">Return to backlog (Clear from today's plan)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Next Action Style</label>
              <select
                value={planningPrefs.nextActionChoiceStyle || ''}
                onChange={(e) => setPlanningPrefs((prev) => ({ ...prev, nextActionChoiceStyle: e.target.value }))}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="">Not specified (Empty)</option>
                <option value="single-next-action">Single next action (Tell me exactly what to do next)</option>
                <option value="several-choices">Several choices (Offer 2-3 options so I feel in control)</option>
              </select>
            </div>
          </div>
        </div>

        {/* SECTION D: ASSISTANCE & INTERVENTION PREFERENCES */}
        <div className="p-4 border border-slate-200/90 rounded-xl bg-slate-50/40 space-y-3.5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
            <div>
              <h4 className="font-bold text-slate-900 text-xs">Section D: Assistance & Intervention Style</h4>
              <p className="text-[11px] text-slate-500">How the assistant should intervene when you get stuck or overwhelmed</p>
            </div>
            <button
              type="button"
              onClick={handleSaveAssistancePrefs}
              disabled={isSavingSection.assistancePreferences}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg font-semibold transition-colors cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSavingSection.assistancePreferences ? 'Saving...' : 'Save Section'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-semibold text-slate-800 mb-1">When I Cannot Start a Task</label>
              <select
                value={assistancePrefs.initiationHelp || ''}
                onChange={(e) => setAssistancePrefs((prev) => ({ ...prev, initiationHelp: e.target.value }))}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="">Not specified (Empty)</option>
                <option value="suggest-2-min-starter">Suggest a 2-minute micro-starter (Zero cognitive load)</option>
                <option value="break-into-micro-steps">Break the task down into 3 tiny sub-steps</option>
                <option value="ask-clarifying-question">Ask what part of the task feels uncertain</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">When I Feel Overwhelmed</label>
              <select
                value={assistancePrefs.overwhelmResponse || ''}
                onChange={(e) => setAssistancePrefs((prev) => ({ ...prev, overwhelmResponse: e.target.value }))}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="">Not specified (Empty)</option>
                <option value="clear-plate-pick-one">Clear the screen, pick just ONE thing, hide the rest</option>
                <option value="encourage-pause">Encourage taking a 5-minute break before resuming</option>
                <option value="sort-by-effort">Sort remaining items by lowest effort first</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Handling Missed Plans</label>
              <select
                value={assistancePrefs.missedPlansHandling || ''}
                onChange={(e) => setAssistancePrefs((prev) => ({ ...prev, missedPlansHandling: e.target.value }))}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="">Not specified (Default: "Never restart. Resume.")</option>
                <option value="no-guilt-resume">Zero guilt: celebrate past wins and resume immediately</option>
                <option value="re-estimate-realistic">Scale back the day's scope to what is realistic</option>
                <option value="inquire-friction">Ask gently what caused friction today</option>
              </select>
            </div>

            <div className="flex items-center gap-3 pt-4">
              <input
                id="proactive-smaller"
                type="checkbox"
                checked={assistancePrefs.proactiveSmallerAlternatives ?? true}
                onChange={(e) => setAssistancePrefs((prev) => ({ ...prev, proactiveSmallerAlternatives: e.target.checked }))}
                className="w-4 h-4 text-blue-600 rounded border-slate-300"
              >
              </input>
              <label htmlFor="proactive-smaller" className="text-xs font-semibold text-slate-800 cursor-pointer">
                Proactively suggest smaller alternatives when tasks are postponed
              </label>
            </div>
          </div>
        </div>

        {/* SECTION E: PERSONAL WORKING PATTERNS & OBSERVATIONS */}
        <div className="p-4 border border-slate-200/90 rounded-xl bg-slate-50/40 space-y-4">
          <div className="border-b border-slate-200 pb-2.5 flex items-center justify-between">
            <div>
              <h4 className="font-bold text-slate-900 text-xs">Section E: Working Pattern Observations</h4>
              <p className="text-[11px] text-slate-500">
                Pattern observations require your explicit confirmation before being treated as facts
              </p>
            </div>
          </div>

          {/* Observations List */}
          <div className="space-y-2">
            {(profile?.observations || []).length === 0 ? (
              <p className="text-[11px] text-slate-400 italic py-2">
                No observations recorded yet. Add an observation below or let the system note patterns over time.
              </p>
            ) : (
              (profile?.observations || []).map((obs) => {
                const isConfirmed = obs.status === 'confirmed';
                const isRejected = obs.status === 'rejected';
                return (
                  <div
                    key={obs.id}
                    className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs transition-colors ${
                      isConfirmed
                        ? 'bg-emerald-50/60 border-emerald-200'
                        : isRejected
                        ? 'bg-slate-100 border-slate-200 opacity-60'
                        : 'bg-white border-blue-200/80 shadow-2xs'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span
                          className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full ${
                            isConfirmed
                              ? 'bg-emerald-100 text-emerald-800'
                              : isRejected
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {obs.status}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {obs.dateRecorded} • Confidence: {obs.confidenceLevel}
                        </span>
                      </div>
                      <p className="font-semibold text-slate-900">{obs.observationText}</p>
                      <p className="text-[11px] text-slate-500">Evidence: {obs.evidenceOrSource}</p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {obs.status !== 'confirmed' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateObservationStatus(obs.id, 'confirmed')}
                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-medium text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Check className="w-3 h-3 stroke-[3]" />
                          <span>Confirm</span>
                        </button>
                      )}
                      {obs.status !== 'rejected' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateObservationStatus(obs.id, 'rejected')}
                          className="px-2.5 py-1 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg font-medium text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                          <span>Reject</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteObservation(obs.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                        title="Delete observation"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Add Observation Form */}
          <form onSubmit={handleAddObservation} className="pt-2 border-t border-slate-200 space-y-2.5">
            <span className="font-semibold text-slate-800 block text-[11px]">Record New Observation:</span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={newObsText}
                onChange={(e) => setNewObsText(e.target.value)}
                placeholder="Observation (e.g. Focus blocks > 45m lead to afternoon fatigue)"
                className="sm:col-span-2 px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800 text-xs"
              />
              <input
                type="text"
                value={newObsSource}
                onChange={(e) => setNewObsSource(e.target.value)}
                placeholder="Source/Evidence (e.g. Self-report, timer data)"
                className="px-3 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800 text-xs"
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-500">Confidence:</span>
                <select
                  value={newObsConfidence}
                  onChange={(e) => setNewObsConfidence(e.target.value as 'low' | 'medium' | 'high')}
                  className="px-2 py-1 border border-slate-300 rounded-lg bg-white text-slate-800 text-xs"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={isAddingObs || !newObsText.trim()}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded-lg font-medium text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAddingObs ? 'Adding...' : 'Add as Suggested'}</span>
              </button>
            </div>
          </form>
        </div>

        {/* SECTION F: MEMORIES FROM CONVERSATIONS (PHASE 6.2.2) */}
        <div className="p-4 border border-slate-200/90 rounded-xl bg-slate-50/40 space-y-4">
          <div className="border-b border-slate-200 pb-2.5 flex items-center justify-between">
            <div>
              <h4 className="font-bold text-slate-900 text-xs">Section F: Memories from Conversations</h4>
              <p className="text-[11px] text-slate-500">
                Insights learned dynamically from your interactions. Suggested memories require your approval before being treated as facts.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {(profile?.memories || []).length === 0 ? (
              <p className="text-[11px] text-slate-400 italic py-2">
                No conversational memories recorded yet. As you chat with LifeOS Intelligence, personal preferences and patterns mentioned in conversation will appear here for review.
              </p>
            ) : (
              (profile?.memories || []).map((mem) => {
                const isConfirmed = mem.status === 'confirmed';
                const isRejected = mem.status === 'rejected';
                const isEditing = editingMemId === mem.id;

                return (
                  <div
                    key={mem.id}
                    className={`p-3 rounded-xl border flex flex-col justify-between gap-3 text-xs transition-colors ${
                      isConfirmed
                        ? 'bg-emerald-50/60 border-emerald-200'
                        : isRejected
                        ? 'bg-slate-100 border-slate-200 opacity-60'
                        : 'bg-white border-blue-200/80 shadow-2xs'
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2 mb-1.5">
                        <span
                          className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full ${
                            isConfirmed
                              ? 'bg-emerald-100 text-emerald-800'
                              : isRejected
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {mem.status}
                        </span>
                        <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                          {mem.category.replace('_', ' ')}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Recorded: {mem.dateRecorded} • Confidence: {mem.confidenceLevel}
                        </span>
                        {mem.hasConflict && (
                          <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                            Conflict: {mem.conflictDetails}
                          </span>
                        )}
                      </div>

                      {isEditing ? (
                        <div className="flex items-center gap-2 mt-1">
                          <input
                            type="text"
                            value={editingMemText}
                            onChange={(e) => setEditingMemText(e.target.value)}
                            className="flex-1 px-3 py-1.5 border border-blue-400 rounded-lg text-xs bg-white text-slate-900"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveMemoryEdit(mem.id)}
                            className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingMemId(null)}
                            className="px-2 py-1.5 bg-slate-200 text-slate-700 hover:bg-slate-300 rounded-lg text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <p className="font-semibold text-slate-900">{mem.memoryText}</p>
                      )}

                      <p className="text-[11px] text-slate-500 mt-0.5">Context: {mem.sourceContext}</p>
                    </div>

                    {!isEditing && (
                      <div className="flex items-center gap-1.5 self-end shrink-0 pt-1">
                        {mem.status !== 'confirmed' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateMemoryStatus(mem.id, 'confirmed')}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-medium text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Check className="w-3 h-3 stroke-[3]" />
                            <span>Confirm</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMemId(mem.id);
                            setEditingMemText(mem.memoryText);
                          }}
                          className="px-2 py-1 bg-white border border-slate-300 hover:border-slate-400 text-slate-700 rounded-lg font-medium text-[11px] transition-colors cursor-pointer"
                        >
                          Edit
                        </button>
                        {mem.status !== 'rejected' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateMemoryStatus(mem.id, 'rejected')}
                            className="px-2.5 py-1 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg font-medium text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                            <span>Reject</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteMemory(mem.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Delete memory"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={showResetConfirm}
        title="Reset Personal Working Profile?"
        message="This will clear your working preferences, recorded difficulties, and observations in MongoDB. This action cannot be undone."
        confirmLabel="Yes, Reset Profile"
        variant="danger"
        onConfirm={handleResetProfile}
        onCancel={() => setShowResetConfirm(false)}
      />
    </Card>
  );
};
