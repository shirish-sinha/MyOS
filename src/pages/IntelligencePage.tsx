import React from 'react';
import { PageHeader } from '../components/common/PageHeader';
import { Badge } from '../components/common/Badge';
import { Card } from '../components/common/Card';
import { AiAssistantPanel } from '../components/ai/AiAssistantPanel';
import { ShieldCheck, Cpu, Database, CheckCircle2 } from 'lucide-react';
import type { AiActionProposal, DeterministicStats } from '../types';

interface IntelligencePageProps {
  stats: DeterministicStats | null;
  onApplyAction: (action: AiActionProposal) => Promise<{ success: boolean; message: string }>;
}

export const IntelligencePage: React.FC<IntelligencePageProps> = ({
  stats,
  onApplyAction,
}) => {
  return (
    <div className="space-y-6">
      <PageHeader
        title="LifeOS Intelligence"
        description="Grounded, private personal productivity assistant powered by your local Qwen3 8B model."
        badge={<Badge variant="accent">LM Studio Local</Badge>}
      />

      {/* Overview Stat Badges */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 flex items-center gap-3 shadow-2xs">
          <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
            <Cpu className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
              Local Inference
            </div>
            <div className="text-xs font-bold text-slate-900">
              Qwen3 8B (Q4_K_M)
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 flex items-center gap-3 shadow-2xs">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <Database className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
              IndexedDB Memory
            </div>
            <div className="text-xs font-bold text-slate-900">
              {stats?.totalTasks ?? 0} Tasks • {stats?.activeProjectsCount ?? 0} Projects
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 flex items-center gap-3 shadow-2xs">
          <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div>
            <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
              Privacy Guard
            </div>
            <div className="text-xs font-bold text-slate-900">
              Zero External Telemetry
            </div>
          </div>
        </div>
      </div>

      {/* Main Assistant Panel */}
      <AiAssistantPanel onApplyAction={onApplyAction} />

      {/* Guardrails Card */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card title="Data Grounding Guarantee" subtitle="Strict factual integrity">
          <ul className="space-y-2 text-xs text-slate-600">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
              <span>Exact statistics (counts, percentages) are calculated deterministically by the application, never hallucinated by the model.</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
              <span>Planned work dates (<code className="bg-slate-100 px-1 py-0.2 rounded font-mono">Plan For</code>) are strictly separated from hard deadlines.</span>
            </li>
          </ul>
        </Card>

        <Card title="Action Safety Architecture" subtitle="User-in-the-loop validation">
          <ul className="space-y-2 text-xs text-slate-600">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
              <span>The AI cannot mutate your database directly. All proposed changes require your explicit click to apply.</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
              <span>You can freely dismiss any AI recommendation without affecting existing records.</span>
            </li>
          </ul>
        </Card>
      </div>
    </div>
  );
};
