import React, { useState, useEffect, useRef } from 'react';
import {
  Send,
  Square,
  AlertCircle,
  Brain,
  Database,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Lightbulb,
  Plus,
  Trash2,
  MessageSquare,
  History,
  Sparkles,
} from 'lucide-react';
import { streamAiChat, fetchAiStatus, type LmStudioStatus } from '../../services/aiService';
import { buildRelevantContext, parseAiActions, extractConversationalMemories } from '../../services/aiContext';
import {
  apiGetChatSessions,
  apiCreateChatSession,
  apiGetChatMessages,
  apiSaveChatMessage,
  apiDeleteChatSession,
  apiAddConversationalMemory,
} from '../../services/api';
import {
  getDbAiSettings,
  getChatSessions as getLocalChatSessions,
  createChatSession as createLocalChatSession,
  getChatMessagesBySession as getLocalChatMessages,
  saveDbChatMessage as saveLocalChatMessage,
  deleteChatSession as deleteLocalChatSession,
} from '../../db';
import { ActionProposalCard } from './ActionProposalCard';
import { MarkdownRenderer } from '../common/MarkdownRenderer';
import { ConfirmDialog } from '../common/ConfirmDialog';
import type { ChatMessage, ChatSession, AiActionProposal, AiSettings } from '../../types';

interface AiAssistantPanelProps {
  onApplyAction: (action: AiActionProposal) => Promise<{ success: boolean; message: string }>;
  className?: string;
  isCompact?: boolean;
}

const STARTER_PROMPTS = [
  'What should I focus on today?',
  'What tasks am I falling behind on?',
  'Summarise my progress this week.',
  'Which project needs more attention?',
  'Am I planning too much for today?',
  'Help me resume my unfinished work.',
];

export const AiAssistantPanel: React.FC<AiAssistantPanelProps> = ({
  onApplyAction,
  className = '',
  isCompact = false,
}) => {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [activeReasoning, setActiveReasoning] = useState('');
  const [status, setStatus] = useState<LmStudioStatus | null>(null);
  const [aiSettings, setAiSettings] = useState<AiSettings | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [contextInfo, setContextInfo] = useState<{ tasks: number; projects: number } | null>(null);
  const [expandedReasoning, setExpandedReasoning] = useState<Record<string, boolean>>({});
  const [isApplyingAction, setIsApplyingAction] = useState(false);
  const [showSessionDrawer, setShowSessionDrawer] = useState(false);
  const [sessionToDelete, setSessionToDelete] = useState<ChatSession | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Load initial settings and sessions from MongoDB (or local fallback)
  useEffect(() => {
    async function loadInitial() {
      const settings = await getDbAiSettings();
      setAiSettings(settings);

      let loadedSessions: ChatSession[] = [];
      try {
        loadedSessions = await apiGetChatSessions();
      } catch {
        loadedSessions = await getLocalChatSessions();
      }

      setSessions(loadedSessions);

      let targetSessionId = '';
      if (loadedSessions.length > 0) {
        targetSessionId = loadedSessions[0].id;
      } else {
        try {
          const newSession = await apiCreateChatSession('General Planning & Focus');
          setSessions([newSession]);
          targetSessionId = newSession.id;
        } catch {
          const newSession = await createLocalChatSession('General Planning & Focus');
          setSessions([newSession]);
          targetSessionId = newSession.id;
        }
      }

      setActiveSessionId(targetSessionId);
      await loadSessionMessages(targetSessionId);
      await checkStatus(settings.serverUrl);
    }
    loadInitial();
  }, []);

  const loadSessionMessages = async (sessionId: string) => {
    let history: ChatMessage[] = [];
    try {
      history = await apiGetChatMessages(sessionId);
    } catch {
      history = await getLocalChatMessages(sessionId);
    }

    if (history.length > 0) {
      setMessages(history);
    } else {
      const welcomeMsg: ChatMessage = {
        id: `msg-welcome-${sessionId}`,
        sessionId,
        role: 'assistant',
        content:
          'Hello! I am **LifeOS Intelligence**, your local AI assistant. I reason directly over your stored tasks, projects, and deadlines in **MongoDB** to help you maintain momentum.\n\nWhat would you like to plan or review right now?',
        timestamp: new Date().toISOString(),
      };
      setMessages([welcomeMsg]);
    }
  };

  const handleSelectSession = async (sessionId: string) => {
    if (isStreaming) return;
    setActiveSessionId(sessionId);
    setShowSessionDrawer(false);
    await loadSessionMessages(sessionId);
  };

  const handleCreateNewSession = async () => {
    if (isStreaming) return;
    let newSession: ChatSession;
    try {
      newSession = await apiCreateChatSession('New Conversation');
    } catch {
      newSession = await createLocalChatSession('New Conversation');
    }
    setSessions([newSession, ...sessions]);
    setActiveSessionId(newSession.id);
    setShowSessionDrawer(false);
    await loadSessionMessages(newSession.id);
  };

  const handleDeleteSessionConfirm = async () => {
    if (!sessionToDelete) return;
    try {
      await apiDeleteChatSession(sessionToDelete.id);
    } catch {
      await deleteLocalChatSession(sessionToDelete.id);
    }
    const updated = sessions.filter((s) => s.id !== sessionToDelete.id);
    setSessions(updated);
    setSessionToDelete(null);

    if (activeSessionId === sessionToDelete.id) {
      if (updated.length > 0) {
        setActiveSessionId(updated[0].id);
        await loadSessionMessages(updated[0].id);
      } else {
        await handleCreateNewSession();
      }
    }
  };

  const checkStatus = async (serverUrl?: string) => {
    const s = await fetchAiStatus(serverUrl);
    setStatus(s);
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, activeReasoning]);

  const handleSend = async (textToSend?: string) => {
    const query = (textToSend || input).trim();
    if (!query || isStreaming || !aiSettings || !activeSessionId) return;

    setErrorMsg(null);
    setInput('');

    const userMessage: ChatMessage = {
      id: `msg-${Date.now()}`,
      sessionId: activeSessionId,
      role: 'user',
      content: query,
      timestamp: new Date().toISOString(),
    };

    const newMessages = [...messages, userMessage];
    setMessages(newMessages);

    try {
      await apiSaveChatMessage(userMessage);
    } catch {
      await saveLocalChatMessage(userMessage);
    }

    // Refresh session list to reflect updated title
    try {
      const refreshed = await apiGetChatSessions();
      setSessions(refreshed);
    } catch {
      // ignore
    }

    // 1. Retrieve grounded context from MongoDB
    const retrieved = await buildRelevantContext(query);
    setContextInfo({
      tasks: retrieved.relevantTaskCount,
      projects: retrieved.relevantProjectCount,
    });

    // 2. Prepare assistant placeholder
    const assistantId = `msg-asst-${Date.now()}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      sessionId: activeSessionId,
      role: 'assistant',
      content: '',
      timestamp: new Date().toISOString(),
    };

    setMessages([...newMessages, assistantPlaceholder]);
    setIsStreaming(true);
    setActiveReasoning('');

    abortControllerRef.current = new AbortController();

    let accumulatedContent = '';
    let accumulatedReasoning = '';

    await streamAiChat(
      newMessages.map((m) => ({ role: m.role, content: m.content })),
      retrieved.formattedContext,
      aiSettings,
      {
        onContent: (chunk) => {
          accumulatedContent += chunk;
          // While streaming, strip raw [ACTION: ...] block if it is being typed
          const displayChunk = accumulatedContent.replace(/\[ACTION:[\s\S]*?\]/g, '').trim();
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: displayChunk || accumulatedContent } : m
            )
          );
        },
        onReasoning: (chunk) => {
          accumulatedReasoning += chunk;
          setActiveReasoning(accumulatedReasoning);
        },
        onError: (err) => {
          setErrorMsg(err);
          setIsStreaming(false);
          const fallbackText = accumulatedContent.trim()
            ? accumulatedContent
            : `⚠️ **Inference Unavailable**: ${err}\n\nPlease check that LM Studio is running on \`${aiSettings.serverUrl}\` with model \`${aiSettings.model}\` loaded.`;

          const errMessage: ChatMessage = {
            id: assistantId,
            sessionId: activeSessionId,
            role: 'assistant',
            content: fallbackText,
            reasoning: accumulatedReasoning || undefined,
            timestamp: new Date().toISOString(),
          };

          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? errMessage : m))
          );

          // Always persist the message so history is never left in an inconsistent or blank state
          apiSaveChatMessage(errMessage).catch(() => saveLocalChatMessage(errMessage)).catch(() => {});
        },
        onDone: async () => {
          setIsStreaming(false);

          // If the model produced reasoning but no visible response text, provide a clear fallback
          const rawText = accumulatedContent.trim()
            ? accumulatedContent
            : (accumulatedReasoning.trim()
                ? "I have analyzed your situation and preferences. How would you like to proceed?"
                : "I didn't receive a response from the model. Please check the connection to LM Studio and try again.");

          const { cleanContent, actions } = parseAiActions(rawText, {
            validTaskIds: retrieved.tasks?.map((t: any) => t.id),
            validProjectIds: retrieved.projects?.map((p: any) => p.id),
          });

          const finalMessage: ChatMessage = {
            id: assistantId,
            sessionId: activeSessionId,
            role: 'assistant',
            content: cleanContent || rawText,
            reasoning: accumulatedReasoning || undefined,
            actions: actions.length > 0 ? actions : undefined,
            timestamp: new Date().toISOString(),
          };

          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? finalMessage : m))
          );

          try {
            await apiSaveChatMessage(finalMessage);
          } catch {
            await saveLocalChatMessage(finalMessage);
          }

          // Extract candidate conversational memories (Phase 6.2.2 & 6.2.3)
          // Memory extraction is completely decoupled in an async try/catch so it can NEVER invalidate or blank the assistant response
          try {
            const extracted = extractConversationalMemories(query, cleanContent || rawText);
            for (const cand of extracted) {
              await apiAddConversationalMemory(
                cand.memoryText,
                cand.category,
                cand.sourceContext,
                cand.confidenceLevel
              ).catch(() => {});
            }
          } catch (memErr) {
            console.warn('[AiAssistant] Memory extraction error:', memErr);
          }

          setActiveReasoning('');

          try {
            const postSessions = await apiGetChatSessions();
            setSessions(postSessions);
          } catch {
            // ignore
          }
        },
      },
      abortControllerRef.current.signal
    );
  };

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsStreaming(false);
    }
  };

  const handleApplyAction = async (action: AiActionProposal) => {
    setIsApplyingAction(true);
    const result = await onApplyAction(action);
    setIsApplyingAction(false);

    if (result.success) {
      setMessages((prev) =>
        prev.map((msg) => {
          if (!msg.actions) return msg;
          return {
            ...msg,
            actions: msg.actions.map((a) =>
              a.id === action.id ? { ...a, status: 'applied' } : a
            ),
          };
        })
      );
    }
  };

  const handleDismissAction = (actionId: string) => {
    setMessages((prev) =>
      prev.map((msg) => {
        if (!msg.actions) return msg;
        return {
          ...msg,
          actions: msg.actions.map((a) =>
            a.id === actionId ? { ...a, status: 'dismissed' } : a
          ),
        };
      })
    );
  };

  const toggleReasoning = (msgId: string) => {
    setExpandedReasoning((prev) => ({
      ...prev,
      [msgId]: !prev[msgId],
    }));
  };

  const activeSession = sessions.find((s) => s.id === activeSessionId);

  return (
    <div
      className={`bg-white rounded-xl border border-slate-200/90 shadow-[0_1px_3px_0_rgba(0,0,0,0.03)] flex flex-col overflow-hidden relative ${className}`}
    >
      {/* Header */}
      <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
            <Brain className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 tracking-tight">
                LifeOS Intelligence
              </h3>
              <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200/60 font-mono">
                {aiSettings?.model || 'qwen/qwen3-8b'}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  status?.connected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'
                }`}
              />
              <span>
                {status?.connected
                  ? `LM Studio Online (${status.latencyMs}ms)`
                  : 'LM Studio Offline'}
              </span>
              {contextInfo && (
                <>
                  <span>•</span>
                  <span className="flex items-center gap-1 text-slate-400">
                    <Database className="w-3 h-3 text-emerald-600" />
                    MongoDB: {contextInfo.tasks} tasks / {contextInfo.projects} projects indexed
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCreateNewSession}
            disabled={isStreaming}
            title="Start new conversation"
            className="inline-flex items-center gap-1 bg-white border border-slate-200 hover:border-blue-300 text-slate-700 hover:text-blue-600 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors shadow-2xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">New Chat</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSessionDrawer(!showSessionDrawer)}
            title="Conversation history"
            className="inline-flex items-center gap-1 bg-white border border-slate-200 hover:border-slate-300 text-slate-700 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors shadow-2xs"
          >
            <History className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">History</span>
          </button>

          <button
            onClick={() => checkStatus(aiSettings?.serverUrl)}
            title="Refresh connection status"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Active Conversation Pill */}
      {activeSession && (
        <div className="px-4 py-2 bg-slate-100/70 border-b border-slate-200/80 flex items-center justify-between text-xs">
          <span className="flex items-center gap-1.5 font-medium text-slate-700 truncate">
            <MessageSquare className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span className="truncate">{activeSession.title}</span>
          </span>
          <span className="text-[10px] text-slate-400 shrink-0">
            {new Date(activeSession.updatedAt).toLocaleDateString()}
          </span>
        </div>
      )}

      {/* History Drawer Overlay */}
      {showSessionDrawer && (
        <div className="absolute inset-y-0 right-0 w-80 bg-white border-l border-slate-200 shadow-xl z-20 flex flex-col animate-in slide-in-from-right-4 duration-150">
          <div className="p-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-blue-600" />
              <span className="font-bold text-xs text-slate-900">Conversations</span>
            </div>
            <button
              onClick={() => setShowSessionDrawer(false)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>

          <div className="p-2 border-b border-slate-100">
            <button
              onClick={handleCreateNewSession}
              className="w-full flex items-center justify-center gap-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 py-1.5 rounded-lg text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Start New Conversation</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {sessions.map((s) => {
              const isCurrent = s.id === activeSessionId;
              return (
                <div
                  key={s.id}
                  onClick={() => handleSelectSession(s.id)}
                  className={`p-2.5 rounded-lg flex items-start justify-between gap-2 cursor-pointer transition-colors text-xs ${
                    isCurrent
                      ? 'bg-blue-50/80 border border-blue-200 text-blue-900 font-medium'
                      : 'hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold leading-tight">
                      {s.title}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-1">
                      {new Date(s.updatedAt).toLocaleDateString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSessionToDelete(s);
                    }}
                    title="Delete conversation"
                    className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Offline Alert Banner */}
      {errorMsg && (
        <div className="bg-rose-50/90 border-b border-rose-200 px-4 py-2 flex items-center gap-2 text-xs text-rose-700">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {status && !status.connected && (
        <div className="bg-amber-50/80 border-b border-amber-200/80 px-4 py-2.5 flex items-start gap-2.5 text-xs text-amber-900">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <span className="font-semibold">LM Studio connection paused: </span>
            {status.error || 'Server is not reachable on http://127.0.0.1:1234.'}
            <span className="block text-[11px] text-amber-700 mt-0.5">
              Ordinary task and project management in MongoDB continues running normally offline.
            </span>
          </div>
        </div>
      )}

      {/* Message Stream */}
      <div className="flex-1 p-4 overflow-y-auto space-y-4 min-h-[350px] max-h-[550px]">
        {messages.map((msg) => {
          const isUser = msg.role === 'user';

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl p-4 text-xs leading-relaxed shadow-2xs ${
                  isUser
                    ? 'bg-blue-600 text-white rounded-br-xs'
                    : 'bg-slate-50/90 text-slate-800 border border-slate-200/80 rounded-bl-xs'
                }`}
              >
                {/* Reasoning Collapse (Qwen3) */}
                {msg.reasoning && (
                  <div className="mb-3 pb-2.5 border-b border-slate-200/70">
                    <button
                      onClick={() => toggleReasoning(msg.id)}
                      className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 hover:text-slate-700"
                    >
                      <Brain className="w-3.5 h-3.5 text-blue-500" />
                      <span>
                        {expandedReasoning[msg.id]
                          ? 'Hide Qwen3 Reasoning'
                          : 'View Qwen3 Reasoning Process'}
                      </span>
                      {expandedReasoning[msg.id] ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                    {expandedReasoning[msg.id] && (
                      <div className="mt-2 p-2.5 bg-white rounded-lg border border-slate-200 text-[11px] text-slate-600 font-mono whitespace-pre-wrap max-h-48 overflow-y-auto">
                        {msg.reasoning}
                      </div>
                    )}
                  </div>
                )}

                {/* Main Message Content */}
                <MarkdownRenderer content={msg.content} />

                {/* Proposed Actions Cards */}
                {msg.actions && msg.actions.length > 0 && (
                  <div className="mt-3 pt-2 border-t border-slate-200/80 space-y-2">
                    <div className="text-[11px] font-semibold text-slate-700 flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                      <span>Proposed Actions (Requires Your Approval)</span>
                    </div>
                    {msg.actions.map((act) => (
                      <ActionProposalCard
                        key={act.id}
                        action={act}
                        onApply={handleApplyAction}
                        onDismiss={handleDismissAction}
                        isApplying={isApplyingAction}
                      />
                    ))}
                  </div>
                )}
              </div>

              <span className="text-[10px] text-slate-400 mt-1 px-1">
                {new Date(msg.timestamp).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
          );
        })}

        {/* Live Streaming Reasoning Indicator */}
        {isStreaming && activeReasoning && (
          <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-200/60 text-xs text-blue-900 max-w-xl">
            <div className="flex items-center gap-2 font-semibold text-[11px] mb-1 text-blue-800">
              <Brain className="w-3.5 h-3.5 animate-pulse text-blue-600" />
              <span>Qwen3 is reasoning...</span>
            </div>
            <p className="text-[11px] text-blue-700 font-mono line-clamp-3">
              {activeReasoning.slice(-200)}
            </p>
          </div>
        )}

        {isStreaming && !activeReasoning && (
          <div className="flex items-center gap-2 text-xs text-slate-400 italic py-2">
            <Sparkles className="w-3.5 h-3.5 animate-spin text-blue-500" />
            <span>Consulting local MongoDB records...</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Starter Prompts */}
      {!isCompact && (
        <div className="px-4 py-2 border-t border-slate-100 bg-slate-50/30 flex items-center gap-2 overflow-x-auto text-xs no-scrollbar">
          <Lightbulb className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          {STARTER_PROMPTS.map((p, idx) => (
            <button
              key={idx}
              onClick={() => handleSend(p)}
              disabled={isStreaming}
              className="whitespace-nowrap px-2.5 py-1 rounded-full bg-white border border-slate-200 hover:border-blue-300 text-[11px] text-slate-600 hover:text-blue-700 hover:bg-blue-50/40 transition-colors shrink-0 shadow-2xs"
            >
              {p}
            </button>
          ))}
        </div>
      )}

      {/* Input Box */}
      <div className="p-3 border-t border-slate-100 bg-white">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask LifeOS Intelligence (grounded in MongoDB)..."
            disabled={isStreaming}
            className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={handleStop}
              className="inline-flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium px-3.5 py-2.5 rounded-lg transition-colors shadow-xs"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-medium px-4 py-2.5 rounded-lg transition-colors shadow-xs"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          )}
        </form>
      </div>

      {/* Confirm Delete Session Dialog */}
      <ConfirmDialog
        isOpen={!!sessionToDelete}
        title="Delete Conversation"
        message={`Are you sure you want to delete "${sessionToDelete?.title}"? All messages in this conversation will be permanently removed.`}
        confirmLabel="Delete Conversation"
        variant="danger"
        onConfirm={handleDeleteSessionConfirm}
        onCancel={() => setSessionToDelete(null)}
      />
    </div>
  );
};
