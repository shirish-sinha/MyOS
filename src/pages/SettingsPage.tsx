import React, { useState, useEffect, useRef } from 'react';
import {
  Database,
  ShieldCheck,
  User,
  Sparkles,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Play,
  Save,
  Download,
  Upload,
  Trash2,
  FileText,
  ArrowRight,
  Server,
  Edit3,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { PersonalWorkingProfileCard } from '../components/settings/PersonalWorkingProfileCard';
import {
  fetchAiStatus,
  fetchAvailableModels,
  testAiConnection,
  type LmStudioStatus,
} from '../services/aiService';
import {
  getBackendStatus,
  apiExportBackup,
  apiCreateDurableBackup,
  apiImportBackup,
  apiGetAiSettings,
  apiSaveAiSettings,
  type BackendServicesStatus,
  type DurableBackupResult,
} from '../services/api';
import {
  getDbAiSettings,
  saveDbAiSettings,
  exportBackupData as exportIndexedDbBackup,
  validateBackupData,
} from '../db';
import type { UserProfile, AiSettings, BackupData } from '../types';
import { canStartLegacyImport } from '../services/migrationStatus';
import type { MigrationPreview } from '../services/migrationComparison';

interface SettingsPageProps {
  user: UserProfile;
  hasDemo: boolean;
  migrationStatus: {
    migrated: boolean;
    needsMigration: boolean;
    details?: Record<string, unknown>;
  };
  onRunMigration: () => Promise<{ success: boolean; report?: Record<string, unknown>; error?: string }>;
  onPreviewLegacyMigration: () => Promise<MigrationPreview>;
  onRemoveDemo: () => Promise<void>;
  onUpdateUserProfile?: (profile: Partial<UserProfile>) => Promise<void>;
  onDataReloaded?: () => Promise<void>;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  user,
  hasDemo,
  migrationStatus,
  onRunMigration,
  onPreviewLegacyMigration,
  onRemoveDemo,
  onUpdateUserProfile,
  onDataReloaded,
}) => {
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [profileName, setProfileName] = useState(user.name);
  const [profileRole, setProfileRole] = useState(user.role);
  const [profileEmail, setProfileEmail] = useState(user.email);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  useEffect(() => {
    setProfileName(user.name);
    setProfileRole(user.role);
    setProfileEmail(user.email);
  }, [user]);
  const [aiSettings, setAiSettings] = useState<AiSettings>({
    serverUrl: 'http://127.0.0.1:1234',
    model: 'qwen/qwen3-8b',
    contextLength: 4096,
    streamResponse: true,
  });

  const [backendStatus, setBackendStatus] = useState<BackendServicesStatus | null>(null);
  const [lmStatus, setLmStatus] = useState<LmStudioStatus | null>(null);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [isTesting, setIsTesting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isMigrating, setIsMigrating] = useState(false);
  const [isPreviewingMigration, setIsPreviewingMigration] = useState(false);
  const [migrationPreview, setMigrationPreview] = useState<MigrationPreview | null>(null);
  const [migrationPreviewError, setMigrationPreviewError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
    latencyMs?: number;
  } | null>(null);
  const [savedFeedback, setSavedFeedback] = useState(false);

  // Backup & Data management state
  const [showDemoConfirm, setShowDemoConfirm] = useState(false);
  const [showImportConfirm, setShowImportConfirm] = useState(false);
  const [showMigrationConfirm, setShowMigrationConfirm] = useState(false);
  const [showDurableBackupConfirm, setShowDurableBackupConfirm] = useState(false);
  const [isCreatingDurableBackup, setIsCreatingDurableBackup] = useState(false);
  const [durableBackupResult, setDurableBackupResult] = useState<DurableBackupResult | null>(null);
  const [durableBackupError, setDurableBackupError] = useState<string | null>(null);
  const [pendingBackup, setPendingBackup] = useState<BackupData | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    async function loadSettings() {
      let stored: AiSettings | null = null;
      try {
        stored = await apiGetAiSettings();
      } catch {
        // fallback
      }
      if (!stored) {
        stored = await getDbAiSettings();
      }
      setAiSettings(stored);
      await refreshAllStatuses(stored.serverUrl);
      await loadModels(stored.serverUrl);
    }
    loadSettings();
  }, []);

  const refreshAllStatuses = async (url: string) => {
    try {
      const bStatus = await getBackendStatus();
      setBackendStatus(bStatus);
    } catch {
      // Backend not running
    }
    const aiS = await fetchAiStatus(url);
    setLmStatus(aiS);
  };

  const loadModels = async (url: string) => {
    setIsRefreshing(true);
    const models = await fetchAvailableModels(url);
    setAvailableModels(models);
    setIsRefreshing(false);
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    const result = await testAiConnection(aiSettings.serverUrl, aiSettings.model);
    setTestResult(result);
    setIsTesting(false);
    await refreshAllStatuses(aiSettings.serverUrl);
  };

  const handleSaveSettings = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await apiSaveAiSettings(aiSettings);
      await saveDbAiSettings(aiSettings).catch(() => {});
      setSavedFeedback(true);
      setStatusMessage('AI configuration saved to MongoDB.');
      setTimeout(() => setSavedFeedback(false), 2500);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(`Failed to save AI configuration to MongoDB: ${msg}`);
    }
  };

  const handleMigration = async () => {
    setIsMigrating(true);
    setShowMigrationConfirm(false);
    setStatusMessage(null);
    setErrorMessage(null);

    const result = await onRunMigration();
    setIsMigrating(false);

    if (result.success) {
      setStatusMessage('The one-time legacy import completed. No verified MongoDB backup was created by this workflow.');
      await refreshAllStatuses(aiSettings.serverUrl);
    } else {
      setErrorMessage(`The legacy import did not complete: ${result.error}. Review migration status and MongoDB contents before any further attempt.`);
    }
  };

  const handleMigrationPreview = async () => {
    setIsPreviewingMigration(true);
    setMigrationPreviewError(null);
    try {
      setMigrationPreview(await onPreviewLegacyMigration());
    } catch (error: unknown) {
      setMigrationPreviewError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsPreviewingMigration(false);
    }
  };

  const handleRemoveDemoConfirm = async () => {
    await onRemoveDemo();
    setShowDemoConfirm(false);
    setStatusMessage('Sample placeholder records removed from database.');
    if (onDataReloaded) await onDataReloaded();
  };

  const handleExportBackup = async () => {
    try {
      let backup: any;
      try {
        backup = await apiExportBackup();
      } catch {
        backup = await exportIndexedDbBackup();
      }

      const jsonStr = JSON.stringify(backup, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const dateStr = new Date().toISOString().split('T')[0];
      link.href = url;
      link.download = `my-life-os-backup-${dateStr}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setStatusMessage('Backup exported successfully.');
      setErrorMessage(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(`Export failed: ${msg}`);
    }
  };

  const handleCreateDurableBackup = async () => {
    setShowDurableBackupConfirm(false);
    setIsCreatingDurableBackup(true);
    setDurableBackupError(null);
    setDurableBackupResult(null);
    try {
      const result = await apiCreateDurableBackup();
      if (result.verified !== true) throw new Error('Independent backup verification did not pass.');
      setDurableBackupResult(result);
    } catch (err: unknown) {
      setDurableBackupError(err instanceof Error ? err.message : 'The local backup could not be created and verified.');
    } finally {
      setIsCreatingDurableBackup(false);
    }
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        const validation = validateBackupData(parsed);
        if (!validation.valid) {
          setErrorMessage(validation.error || 'Invalid backup file structure.');
          return;
        }
        setPendingBackup(parsed as BackupData);
        setShowImportConfirm(true);
        setErrorMessage(null);
      } catch {
        setErrorMessage('Failed to parse backup JSON file. Ensure it is valid JSON.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmImport = async () => {
    if (!pendingBackup) return;
    try {
      const result = await apiImportBackup(pendingBackup, importMode);
      setShowImportConfirm(false);
      setPendingBackup(null);
      setStatusMessage(
        `Import successful: Restored ${result.tasksCount} tasks and ${result.projectsCount} projects to MongoDB.`
      );
      if (onDataReloaded) await onDataReloaded();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(`Import failed: ${msg}`);
    }
  };

  const isMongoOnline = backendStatus?.mongo?.connected ?? false;
  const canStartMigration = canStartLegacyImport(migrationStatus);
  const previousMigrationStatus = migrationStatus.details?.status;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & System"
        description="Configuration, local MongoDB architecture, data migration, and local AI connection."
        badge={<Badge variant="accent">Stage 2.2: MongoDB Active</Badge>}
      />

      {statusMessage && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2.5 shadow-2xs">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center gap-2.5 shadow-2xs">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* 1. LOCAL MONGODB STATUS & MIGRATION CARD */}
      <Card
        title="Database Engine (Local MongoDB)"
        subtitle="Single source of truth running on mongodb://127.0.0.1:27017/my_life_os"
        headerAction={
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
              isMongoOnline
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                isMongoOnline ? 'bg-emerald-500' : 'bg-rose-500'
              }`}
            />
            {isMongoOnline ? `MongoDB Connected (${backendStatus?.mongo.latencyMs}ms)` : 'Disconnected'}
          </span>
        }
      >
        <div className="space-y-4 text-xs">
          {/* Connection summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
              <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block">
                Server Address
              </span>
              <span className="font-mono text-xs text-slate-900 font-medium">
                127.0.0.1:27017
              </span>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
              <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block">
                Database Name
              </span>
              <span className="font-mono text-xs text-slate-900 font-medium">
                my_life_os
              </span>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
              <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block">
                IndexedDB Status
              </span>
              <span className="text-xs text-slate-700 font-medium">
                Retained as Local Backup
              </span>
            </div>
          </div>

          {/* Migration Status & Trigger */}
          <div className="p-4 rounded-xl border border-blue-200/90 bg-blue-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-blue-600" />
                <span className="font-bold text-slate-900 text-xs">
                  IndexedDB ➔ MongoDB Migration
                </span>
                {migrationStatus.migrated ? (
                  <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-100 px-2 py-0.2 rounded-full">
                    Completed
                  </span>
                ) : migrationStatus.details ? (
                  <span className="text-[10px] font-semibold text-rose-700 bg-rose-100 px-2 py-0.2 rounded-full">
                    Review Required
                  </span>
                ) : migrationStatus.needsMigration ? (
                  <span className="text-[10px] font-semibold text-amber-700 bg-amber-100 px-2 py-0.2 rounded-full">
                    Ready to Migrate
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold text-slate-700 bg-slate-100 px-2 py-0.2 rounded-full">
                    Up to Date
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                {migrationStatus.migrated
                  ? `The one-time legacy import completed on ${new Date(
                      migrationStatus.details?.migratedAt as string || ''
                    ).toLocaleString()}. Repeat imports are disabled.`
                  : migrationStatus.details
                  ? `A previous import attempt is marked "${String(previousMigrationStatus || 'unknown')}". Further attempts are blocked and require review.`
                  : migrationStatus.needsMigration
                  ? 'Legacy browser records are available for a one-time import. MongoDB must be empty, and the operation does not create a verified backup.'
                  : 'MongoDB is active as the single source of truth. No legacy IndexedDB data requires migration.'}
              </p>
            </div>

            <div className="flex flex-wrap gap-2 shrink-0 self-start sm:self-auto">
              <button
                type="button"
                onClick={handleMigrationPreview}
                disabled={isPreviewingMigration || !isMongoOnline}
                className="inline-flex items-center gap-1.5 border border-blue-300 bg-white hover:bg-blue-50 disabled:bg-slate-100 disabled:text-slate-400 text-blue-800 px-3.5 py-2 rounded-lg font-medium transition-colors"
              >
                <span>{isPreviewingMigration ? 'Comparing...' : 'Review legacy data differences'}</span>
              </button>
              {canStartMigration && <button
                type="button"
                onClick={() => setShowMigrationConfirm(true)}
                disabled={isMigrating || !isMongoOnline}
                className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white px-3.5 py-2 rounded-lg font-medium transition-colors shadow-xs"
              >
                <span>{isMigrating ? 'Importing...' : 'Review One-Time Import'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>}
            </div>
          </div>
          <p className="text-xs text-slate-600">This is a read-only comparison. No data will be added, overwritten, or deleted.</p>
          {migrationPreviewError && <p role="alert" className="text-xs text-rose-700">Preview failed: {migrationPreviewError}</p>}
          {migrationPreview && <MigrationPreviewPanel preview={migrationPreview} />}
        </div>
      </Card>

      {/* 2. DATA MANAGEMENT & BACKUP SECTION */}
      <Card
        title="Personal Data Management & Backup"
        subtitle="Export portable JSON backups from MongoDB or restore records"
      >
        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-900">Verified local backup</h3>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                  Creates a new timestamped backup of all discovered collections on this computer, then independently verifies the saved file. Your application data is not changed.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDurableBackupConfirm(true)}
                disabled={isCreatingDurableBackup}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 font-medium text-white transition-colors hover:bg-emerald-800 disabled:bg-slate-300"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {isCreatingDurableBackup ? 'Creating and verifying...' : 'Create verified local backup'}
              </button>
            </div>
            {durableBackupResult && <div role="status" className="mt-3 rounded-lg border border-emerald-200 bg-white p-3 text-[11px] text-emerald-900">
              <div className="font-semibold">Backup created and verified</div>
              <div className="mt-1 grid grid-cols-2 md:grid-cols-4 gap-2">
                <span>Time: {new Date(durableBackupResult.createdAt).toLocaleString()}</span>
                <span>File size: {durableBackupResult.fileSizeBytes.toLocaleString()} bytes</span>
                <span>Collections: {durableBackupResult.collectionCount}</span>
                <span>Documents: {durableBackupResult.documentCount}</span>
              </div>
              <div className="mt-1">Verification: passed (format v{durableBackupResult.formatVersion})</div>
            </div>}
            {durableBackupError && <p role="alert" className="mt-3 text-[11px] text-rose-700">Backup failed: {durableBackupError}</p>}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/50 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 font-bold text-slate-900 mb-1">
                  <Download className="w-4 h-4 text-blue-600" />
                  <span>Export Backup (JSON)</span>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed mb-4">
                  Downloads an exact snapshot of your MongoDB database (tasks, projects, milestones, habits, settings, and chat history).
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportBackup}
                className="inline-flex items-center justify-center gap-1.5 bg-white border border-slate-300 hover:border-blue-400 text-slate-800 hover:text-blue-600 px-3 py-2 rounded-lg font-medium transition-colors shadow-2xs"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export MongoDB Backup</span>
              </button>
            </div>

            <div className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/50 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 font-bold text-slate-900 mb-1">
                  <Upload className="w-4 h-4 text-emerald-600" />
                  <span>Import Backup (JSON)</span>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed mb-4">
                  Restore records into MongoDB from a previously exported JSON backup file with schema validation.
                </p>
              </div>
              <div>
                <input
                  type="file"
                  ref={fileInputRef}
                  accept=".json,application/json"
                  onChange={handleFileSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-1.5 bg-white border border-slate-300 hover:border-emerald-400 text-slate-800 hover:text-emerald-700 px-3 py-2 rounded-lg font-medium transition-colors shadow-2xs"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Select Backup File to Import...</span>
                </button>
              </div>
            </div>
          </div>

          {/* Demo Data Management Banner */}
          <div className="p-4 rounded-xl border border-slate-200/90 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <FileText className="w-4 h-4 text-amber-600" />
                <span>Sample Demo Records</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {hasDemo
                  ? 'Sample placeholder tasks and projects are currently in your database.'
                  : 'Demo records have been cleared. All records are your real personal data.'}
              </p>
            </div>
            {hasDemo ? (
              <button
                type="button"
                onClick={() => setShowDemoConfirm(true)}
                className="inline-flex items-center gap-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 px-3.5 py-2 rounded-lg font-medium transition-colors shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove Demo Records</span>
              </button>
            ) : (
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                Clean Personal Workspace
              </span>
            )}
          </div>
        </div>
      </Card>

      {/* 3. PERSONAL WORKING PROFILE (PHASE 6.2) */}
      <PersonalWorkingProfileCard />

      {/* 4. LM STUDIO AI CONFIGURATION SECTION */}
      <Card
        title="Local AI Inference (LM Studio)"
        subtitle="Manage connection to your local Qwen3 8B model via LM Studio"
        headerAction={
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                lmStatus?.connected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  lmStatus?.connected ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
              />
              {lmStatus?.connected ? 'LM Studio Connected' : 'Disconnected'}
            </span>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          {lmStatus && !lmStatus.connected && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-lg flex items-start gap-3 text-rose-800">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">LM Studio is unreachable</p>
                <p className="mt-0.5 text-[11px] text-rose-700">
                  {lmStatus.error ||
                    'Ensure LM Studio is open and the local server is started on the specified address.'}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                LM Studio Server Address
              </label>
              <input
                type="text"
                value={aiSettings.serverUrl}
                onChange={(e) =>
                  setAiSettings((prev) => ({ ...prev, serverUrl: e.target.value }))
                }
                placeholder="http://127.0.0.1:1234"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 font-mono focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Standard default local OpenAI-compatible endpoint.
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Selected Model
                </label>
                <button
                  type="button"
                  onClick={() => loadModels(aiSettings.serverUrl)}
                  disabled={isRefreshing}
                  className="text-[11px] text-blue-600 hover:text-blue-700 flex items-center gap-1 font-medium"
                >
                  <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span>Refresh Models</span>
                </button>
              </div>

              {availableModels.length > 0 ? (
                <select
                  value={aiSettings.model}
                  onChange={(e) =>
                    setAiSettings((prev) => ({ ...prev, model: e.target.value }))
                  }
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 font-mono focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                >
                  {availableModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={aiSettings.model}
                  onChange={(e) =>
                    setAiSettings((prev) => ({ ...prev, model: e.target.value }))
                  }
                  placeholder="qwen/qwen3-8b"
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 font-mono focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              )}
              <p className="text-[11px] text-slate-400 mt-1">
                Currently configured for Qwen3 8B (Q4_K_M GGUF).
              </p>
            </div>
          </div>

          {testResult && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 ${
                testResult.success
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {testResult.success ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <div>
                <p className="font-semibold">
                  {testResult.success ? 'Inference Verified' : 'Inference Failed'}
                  {testResult.latencyMs ? ` (${testResult.latencyMs}ms)` : ''}
                </p>
                <p className="text-[11px] mt-0.5">{testResult.message}</p>
              </div>
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={isTesting}
                className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-medium px-3.5 py-2 rounded-lg transition-colors shadow-xs"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{isTesting ? 'Testing Inference...' : 'Test Connection'}</span>
              </button>

              <button
                type="button"
                onClick={() => refreshAllStatuses(aiSettings.serverUrl)}
                className="inline-flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium px-3.5 py-2 rounded-lg transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Check Status</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleSaveSettings}
              className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium px-4 py-2 rounded-lg transition-colors shadow-xs"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savedFeedback ? 'Saved!' : 'Save Configuration'}</span>
            </button>
          </div>
        </div>
      </Card>

      {/* 4. USER PROFILE & STORAGE ENGINE */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card
          title="User Profile"
          subtitle="Local single-user configuration"
          headerAction={
            !isEditingProfile && (
              <button
                type="button"
                onClick={() => setIsEditingProfile(true)}
                className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 font-medium px-2 py-1 rounded hover:bg-blue-50 transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit Profile</span>
              </button>
            )
          }
        >
          {isEditingProfile ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setIsSavingProfile(true);
                try {
                  if (onUpdateUserProfile) {
                    await onUpdateUserProfile({
                      name: profileName.trim() || 'User',
                      role: profileRole.trim() || 'Personal Workspace',
                      email: profileEmail.trim(),
                    });
                  }
                  setIsEditingProfile(false);
                  setStatusMessage('User profile updated and saved to MongoDB.');
                } catch (err: unknown) {
                  const msg = err instanceof Error ? err.message : String(err);
                  setErrorMessage(`Failed to update profile: ${msg}`);
                } finally {
                  setIsSavingProfile(false);
                }
              }}
              className="space-y-3 py-1"
            >
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Workspace Label / Role
                  </label>
                  <input
                    type="text"
                    value={profileRole}
                    onChange={(e) => setProfileRole(e.target.value)}
                    placeholder="e.g. Personal Workspace"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Email (Optional)
                  </label>
                  <input
                    type="email"
                    value={profileEmail}
                    onChange={(e) => setProfileEmail(e.target.value)}
                    placeholder="name@example.local"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setProfileName(user.name);
                    setProfileRole(user.role);
                    setProfileEmail(user.email);
                    setIsEditingProfile(false);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile || !profileName.trim()}
                  className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white rounded-lg text-xs font-medium transition-colors shadow-xs"
                >
                  {isSavingProfile ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </form>
          ) : (
            <div className="flex items-center gap-4 py-2">
              <div className="w-12 h-12 rounded-full bg-slate-900 text-white flex items-center justify-center font-bold text-sm shrink-0">
                {user.initials}
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">{user.name}</h3>
                <p className="text-xs text-slate-500 truncate">{user.email || 'No email configured'}</p>
                <div className="flex items-center gap-1.5 mt-1 text-[11px] text-slate-400">
                  <User className="w-3 h-3 shrink-0" />
                  <span className="truncate">{user.role}</span>
                </div>
              </div>
            </div>
          )}
        </Card>

        <Card title="Storage Architecture" subtitle="Local Database Engine">
          <div className="space-y-3 py-1 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-600 flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-blue-600" />
                Primary Source of Truth
              </span>
              <span className="font-mono text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded text-[11px] border border-emerald-200 font-semibold">
                MongoDB (my_life_os)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                Data Privacy
              </span>
              <span className="text-slate-500 text-[11px]">
                100% Client-Side Local
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-blue-600" />
                Express Backend Engine
              </span>
              <span className="text-slate-500 text-[11px]">
                127.0.0.1:3001
              </span>
            </div>
          </div>
        </Card>
      </div>

      {/* 5. GUIDING PHILOSOPHY */}
      <Card title="Product Philosophy" subtitle="Design principles of My Life OS">
        <div className="space-y-3 text-xs text-slate-600">
          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200/80">
            <h4 className="font-semibold text-slate-900 flex items-center gap-1.5 mb-1">
              <Sparkles className="w-3.5 h-3.5 text-blue-600" />
              Never Restart. Resume.
            </h4>
            <p className="text-slate-600 text-[11px] leading-relaxed">
              Productivity systems often collapse when a break or lapse occurs. My Life OS is designed around resilient resumption—eliminating guilt, reducing cognitive friction, and keeping your next high-leverage action clear.
            </p>
          </div>
        </div>
      </Card>

      {/* Confirm Migration Dialog */}
      <ConfirmDialog
        isOpen={showMigrationConfirm}
        title="One-Time Legacy Import"
        message="This imports legacy browser records into MongoDB only when the destination collections are empty. This workflow does not create a verified backup and does not provide conflict resolution. If the import fails or is interrupted, further attempts will be blocked until the data is reviewed."
        confirmLabel="Proceed with One-Time Import"
        variant="primary"
        onConfirm={handleMigration}
        onCancel={() => setShowMigrationConfirm(false)}
      />

      <ConfirmDialog
        isOpen={showDurableBackupConfirm}
        title="Create a verified local backup?"
        message="This will create a new timestamped backup of every discovered application collection in the configured local backup folder. The saved file and manifest will be independently verified. Existing backups will not be replaced, and MongoDB records will not be changed."
        confirmLabel="Create and Verify Backup"
        variant="primary"
        onConfirm={handleCreateDurableBackup}
        onCancel={() => setShowDurableBackupConfirm(false)}
      />

      {/* Confirm Demo Removal Dialog */}
      <ConfirmDialog
        isOpen={showDemoConfirm}
        title="Remove Sample Demo Records"
        message="This will delete only the sample tasks and sample projects from MongoDB. Any real user tasks or projects you have added will be preserved."
        confirmLabel="Remove Demo Data"
        variant="warning"
        onConfirm={handleRemoveDemoConfirm}
        onCancel={() => setShowDemoConfirm(false)}
      />

      {/* Confirm Import Dialog */}
      {showImportConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-xl shadow-xl border border-slate-200/90 p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Import Backup Data to MongoDB</h3>
            <p className="text-xs text-slate-600">
              Found {pendingBackup?.tasks.length || 0} tasks and {pendingBackup?.projects.length || 0} projects in the selected backup.
            </p>
            <div className="space-y-2 text-xs">
              <label className={`flex items-center gap-2.5 p-2.5 rounded-lg border cursor-pointer ${importMode === 'merge' ? 'bg-blue-50/50 border-blue-300' : 'bg-slate-50 border-slate-200'}`}>
                <input
                  type="radio"
                  name="importMode"
                  value="merge"
                  checked={importMode === 'merge'}
                  onChange={() => setImportMode('merge')}
                  className="text-blue-600"
                />
                <div>
                  <span className="font-semibold block text-slate-900">Merge with existing data</span>
                  <span className="text-[11px] text-slate-500">Adds backup items without deleting existing records.</span>
                </div>
              </label>

              <label className={`flex items-center gap-2.5 p-2.5 rounded-lg border cursor-pointer ${importMode === 'replace' ? 'bg-rose-50 border-rose-300' : 'bg-slate-50 border-slate-200'}`}>
                <input
                  type="radio"
                  name="importMode"
                  value="replace"
                  checked={importMode === 'replace'}
                  onChange={() => setImportMode('replace')}
                  className="text-rose-600"
                />
                <div>
                  <span className="font-semibold block text-rose-950">Replace entire database (Caution)</span>
                  <span className="text-[11px] text-rose-700">Clears current MongoDB records and restores the backup.</span>
                </div>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setShowImportConfirm(false);
                  setPendingBackup(null);
                }}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                className="px-4 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors shadow-xs"
              >
                Proceed with Import
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const PREVIEW_CLASS_LABELS: Record<keyof MigrationPreview['counts'], string> = {
  identical: 'Identical',
  localOnly: 'Local only',
  mongoOnly: 'MongoDB only',
  conflict: 'Conflicts',
  invalid: 'Invalid / unmatchable',
  possibleResurrection: 'Possible resurrection',
};

const MigrationPreviewPanel: React.FC<{ preview: MigrationPreview }> = ({ preview }) => (
  <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-4" aria-label="Read-only migration preview">
    <div>
      <h3 className="font-semibold text-sm text-slate-900">Read-only comparison results</h3>
      <p className="text-[11px] text-slate-500">{preview.totalRecords} source records examined across IndexedDB and MongoDB.</p>
      <p className="text-[11px] text-slate-500">MongoDB migration history: {preview.migrationHistory.exists ? `found${preview.migrationHistory.status ? ` (${preview.migrationHistory.status})` : ''}` : 'not found'}. Local-only records with history are marked as possible resurrection; this is not proof of deletion.</p>
    </div>
    <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
      {(Object.keys(PREVIEW_CLASS_LABELS) as (keyof MigrationPreview['counts'])[]).map((key) => (
        <div key={key} className="rounded-lg bg-slate-50 px-3 py-2">
          <div className="text-[10px] text-slate-500">{PREVIEW_CLASS_LABELS[key]}</div>
          <div className="text-sm font-semibold text-slate-900">{preview.counts[key]}</div>
        </div>
      ))}
    </div>
    <div className="space-y-2">
      {preview.collections.map((collection) => (
        <details key={collection.name} className="rounded-lg border border-slate-200 px-3 py-2">
          <summary className="cursor-pointer text-xs font-semibold text-slate-800">
            {collection.name} · identity: {collection.identity} · {Object.entries(collection.counts).filter(([, count]) => count > 0).map(([kind, count]) => `${PREVIEW_CLASS_LABELS[kind as keyof MigrationPreview['counts']]} ${count}`).join(' · ') || 'No records'}
          </summary>
          <div className="mt-3 space-y-2">
            {collection.entries.map((entry, index) => (
              <details key={`${entry.identity}-${entry.classification}-${index}`} className="rounded border border-slate-100 bg-slate-50 px-2.5 py-2">
                <summary className="cursor-pointer text-[11px] text-slate-800">
                  <span className="font-semibold">{PREVIEW_CLASS_LABELS[entry.classification]}</span> · {entry.label}
                </summary>
                {entry.reason && <p className="mt-1 text-[11px] text-amber-800">{entry.reason}</p>}
                {!!entry.differences?.length && <div className="mt-2 space-y-2">
                  {entry.differences.map((difference) => (
                    <div key={difference.field} className="grid grid-cols-1 md:grid-cols-3 gap-1 text-[10px]">
                      <span className="font-semibold text-slate-700 break-all">{difference.field}</span>
                      <pre className="whitespace-pre-wrap break-words text-slate-600">Local: {JSON.stringify(difference.local)}</pre>
                      <pre className="whitespace-pre-wrap break-words text-slate-600">MongoDB: {JSON.stringify(difference.mongo)}</pre>
                    </div>
                  ))}
                </div>}
              </details>
            ))}
          </div>
        </details>
      ))}
    </div>
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
      <h4 className="text-xs font-semibold text-amber-950">Coverage limits</h4>
      <p className="text-[11px] text-amber-900">Focus sessions, habit completions, weekly reviews, and personal profiles have no corresponding legacy IndexedDB stores in this snapshot. Their MongoDB records are counted, not compared or proposed for migration.</p>
      <ul className="mt-1 text-[11px] text-amber-900">
        {preview.coverage.map((item) => <li key={item.name}>{item.name}: {item.mongoCount ?? 'unknown'} records · {item.status}</li>)}
      </ul>
    </div>
    <p className="text-[10px] text-slate-500">This preview contains no action to apply, sync, restore, or migrate these differences.</p>
  </section>
);
