import type { Priority } from '../types';

export function sanitizeVisibleText(text: string): string {
  if (!text) return '';
  return text
    .replace(/\[?CONFIRMED_PREFERENCES?\]?:?\s*/gi, '')
    .replace(/\[?CONFIRMED_DIFFICULT(?:Y|IES)(?::\s*[^\]\n]+)?\]?:?\s*/gi, '')
    .replace(/\[?CONFIRMED_OBSERVATIONS?\]?:?\s*/gi, '')
    .replace(/\[?SUGGESTED_OBSERVATION(?:\s*\([^\]\n]+\))?:\s*([^\]\n]+)\]?/gi, '$1')
    .replace(/\[?SUGGESTED_OBSERVATIONS?\]?:?\s*/gi, '')
    .replace(/\[?REJECTED_OBSERVATION:\s*"?([^"\]\n]+)"?\]?/gi, '$1')
    .replace(/\[?UNKNOWN_INFORMATION\]?:?\s*/gi, '')
    .replace(/\[?CONFIRMED(?:_CONVERSATIONAL)?_MEMOR(?:Y|IES)\]?:?\s*/gi, '')
    .replace(/\[?SUGGESTED(?:_CONVERSATIONAL)?_MEMORY:\s*"?([^"\]\n]+)"?\]?/gi, '$1')
    .replace(/\[?SUGGESTED(?:_CONVERSATIONAL)?_MEMORIES\]?:?\s*/gi, '')
    .replace(/\[?REJECTED(?:_CONVERSATIONAL)?_MEMORY:\s*"?([^"\]\n]+)"?\]?/gi, '$1')
    .replace(/\[?REJECTED(?:_CONVERSATIONAL)?_MEMORIES\]?:?\s*/gi, '')
    .replace(/\bobs-\d+-[a-z0-9]+\b/gi, '')
    .replace(/\bmem-\d+-[a-z0-9]+\b/gi, '')
    .replace(/\[ACTION:\s*\{[\s\S]*?\}\s*\]/gi, '')
    .replace(/  +/g, ' ')
    .trim();
}

export function getPriorityBadgeClass(priority: Priority): string {
  switch (priority) {
    case 'urgent':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'high':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'medium':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'low':
      return 'bg-slate-50 text-slate-600 border-slate-200';
    default:
      return 'bg-slate-50 text-slate-600 border-slate-200';
  }
}
