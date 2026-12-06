import React from 'react';
import { Check, X, Sparkles, ArrowRight } from 'lucide-react';
import type { AiActionProposal } from '../../types';
import { sanitizeVisibleText } from '../../utils/formatters';

interface ActionProposalCardProps {
  action: AiActionProposal;
  onApply: (action: AiActionProposal) => void;
  onDismiss: (actionId: string) => void;
  isApplying?: boolean;
}

export const ActionProposalCard: React.FC<ActionProposalCardProps> = ({
  action,
  onApply,
  onDismiss,
  isApplying = false,
}) => {
  const isApplied = action.status === 'applied';
  const isDismissed = action.status === 'dismissed';

  if (isDismissed) {
    return null;
  }

  return (
    <div
      className={`my-3 p-3.5 rounded-xl border transition-all text-xs ${
        isApplied
          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
          : 'bg-white border-blue-200/90 shadow-xs text-slate-800'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div
            className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
              isApplied
                ? 'bg-emerald-600 text-white'
                : 'bg-blue-50 text-blue-600 border border-blue-200'
            }`}
          >
            {isApplied ? (
              <Check className="w-3.5 h-3.5 stroke-[3]" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-900 text-xs">
                {sanitizeVisibleText(action.title)}
              </span>
              <span
                className={`text-[10px] font-medium px-2 py-0.2 rounded-full uppercase tracking-wider ${
                  isApplied
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-blue-50 text-blue-700 border border-blue-200'
                }`}
              >
                {isApplied ? 'Applied' : 'Proposed Change'}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 mt-1">
              {sanitizeVisibleText(action.description)}
            </p>

            {action.type === 'break_down_task' && Array.isArray(action.details.subtasks) && (
              <ul className="mt-2 space-y-1 pl-2 border-l-2 border-blue-200">
                {(action.details.subtasks as string[]).map((step, idx) => (
                  <li key={idx} className="text-[11px] text-slate-600 flex items-center gap-1.5">
                    <ArrowRight className="w-3 h-3 text-blue-500 shrink-0" />
                    <span>{step}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {!isApplied && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => onApply(action)}
              disabled={isApplying}
              title="Apply change to IndexedDB"
              className="inline-flex items-center gap-1 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-[11px] font-medium px-2.5 py-1.5 rounded-lg transition-colors shadow-xs"
            >
              <Check className="w-3 h-3" />
              <span>Apply</span>
            </button>
            <button
              onClick={() => onDismiss(action.id)}
              disabled={isApplying}
              title="Dismiss suggestion"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
