'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  ArrowUpRight,
  Search,
  Paperclip,
  Plus,
  RotateCcw,
  Copy,
  Trash2,
  Database,
  Check,
} from 'lucide-react';
import { toast } from 'sonner';
import type { Board } from '@/context/QuoteContext';
import type {
  AiAssistResponse,
  AiAssistIntent,
  AiMissingItemSuggestion,
  AiPreselectionPatch,
  EstimatingNavigationTarget,
  GroundedCatalogSuggestion,
} from '@/lib/ai-assistant';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Conversation,
  Message,
  MessageActions,
  MessageAction,
  Suggestions,
  Suggestion,
  PromptInput,
  PromptInputAttachments,
  PromptInputAttachment,
  PromptInputTextarea,
  PromptInputToolbar,
  PromptInputSubmit,
  ToolActivity,
  Sources,
  Source,
  ToolConfirmation,
  AiErrorAlert,
  AiMarkdown,
  StreamingPlaceholder,
  type PromptStatus,
  type ToolActivityState,
  type AiActivityStep,
} from '@/components/ui/ai';
import { formatCurrency } from '@/lib/utils';
import SldExtractionReviewCard from './SldExtractionReviewCard';
import type { SldExtractedBoard, SldExtractionDocument } from '@/lib/sld-requirements-model';

interface ToolRunRecord {
  name: string;
  state: ToolActivityState;
  detail?: string;
}

interface RetryPayload {
  kind: 'prompt' | 'sld';
  promptText: string;
  intent: AiAssistIntent;
  file?: File;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text?: string;
  isStreaming?: boolean;
  stoppedPartial?: boolean;
  attachmentName?: string;
  data?: AiAssistResponse;
  sldExtraction?: SldExtractionDocument;
  sldCached?: boolean;
  error?: string;
  tool?: ToolRunRecord;
  activities?: AiActivityStep[];
  retryPayload?: RetryPayload;
  appliedPatch?: boolean;
  dismissedPatch?: boolean;
  addedSkus?: string[];
}

function upsertActivity(
  existing: AiActivityStep[] | undefined,
  next: AiActivityStep
): AiActivityStep[] {
  const list = existing ? [...existing] : [];
  const idx = list.findIndex((item) => item.id === next.id);
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...next };
  } else {
    list.push(next);
  }
  return list;
}

function markRunningActivitiesState(
  existing: AiActivityStep[] | undefined,
  state: ToolActivityState,
  detail?: string
): AiActivityStep[] | undefined {
  if (!existing || existing.length === 0) return existing;
  return existing.map((step) =>
    step.state === 'running'
      ? { ...step, state, detail: detail || step.detail }
      : step
  );
}

interface AiAssistantDrawerProps {
  isOpen: boolean;
  quoteId: string;
  quoteNumber?: string;
  projectRef?: string;
  board: Board | null;
  initialIntent?: AiAssistIntent;
  onClose: () => void;
  onOpenCatalogForSuggestion: (suggestion: AiMissingItemSuggestion) => void;
  onApplyPreselectionPatch: (patch: AiPreselectionPatch) => Promise<void>;
  onAddGroundedCatalogItem: (item: GroundedCatalogSuggestion, quantity?: number) => Promise<void>;
  onApproveSldBoard?: (sldBoard: SldExtractedBoard, sourceFilename: string) => Promise<void>;
  onNavigateToTarget?: (target: EstimatingNavigationTarget) => void;
}

const WELCOME_TURN: ChatTurn = {
  id: 'welcome',
  role: 'assistant',
  text: 'Paste a tender specification or attach an SLD file to extract board setup fields and verified Chadwick catalogue matches, or ask for missing-item checks and rule explanations. All changes require your confirmation.',
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function parseBoardSummary(board: Board | null): string[] {
  if (!board?.config) return [];
  let cfg: Record<string, any> = {};
  if (typeof board.config === 'string') {
    try {
      cfg = JSON.parse(board.config) || {};
    } catch {
      return [];
    }
  } else {
    cfg = board.config;
  }
  return [cfg.enclosureType, cfg.currentRating, cfg.faultRating, cfg.ipRating].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0
  );
}

export default function AiAssistantDrawer({
  isOpen,
  quoteId,
  quoteNumber,
  projectRef,
  board,
  onClose,
  onOpenCatalogForSuggestion,
  onApplyPreselectionPatch,
  onAddGroundedCatalogItem,
  onApproveSldBoard,
  onNavigateToTarget,
}: AiAssistantDrawerProps) {
  const [input, setInput] = useState('');
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [status, setStatus] = useState<PromptStatus>('ready');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const historyKey = useMemo(
    () => `q2c_ai_history_v2:${quoteId}:${board?.id || 'none'}`,
    [quoteId, board?.id]
  );

  const [messages, setMessages] = useState<ChatTurn[]>([WELCOME_TURN]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Load database-backed conversation history scoped to authorised user, quote and board
  useEffect(() => {
    if (!isOpen || !board?.id) return;
    let cancelled = false;
    setLoadingHistory(true);

    fetch(
      `/api/ai/conversations?quoteId=${encodeURIComponent(quoteId)}&boardId=${encodeURIComponent(board.id)}`,
      { cache: 'no-store' }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (cancelled) return;
        const dbMsgs = Array.isArray(payload?.messages) ? payload.messages : [];
        if (dbMsgs.length > 0) {
          const hydrated: ChatTurn[] = dbMsgs.map((m: any) => ({
            id: m.id,
            role: m.role === 'user' ? 'user' : 'assistant',
            text: m.role === 'user' ? m.content : m.structuredJson ? undefined : m.content,
            attachmentName: m.attachmentName || undefined,
            data: m.structuredJson || undefined,
            sldExtraction: m.structuredJson?.extraction || undefined,
            sldCached: Boolean(m.structuredJson?.cached),
            addedSkus: [],
            tool:
              m.role === 'assistant' && m.model
                ? {
                    name: `${m.model}${m.mode === 'openai' ? ' · Responses API' : ' · Q2C Fallback'}`,
                    state:
                      m.status === 'cancelled'
                        ? 'aborted'
                        : m.status === 'error'
                        ? 'error'
                        : 'completed',
                    detail: `${m.totalTokens || 0} tokens${
                      m.latencyMs ? ` · ${m.latencyMs}ms` : ''
                    }${m.estimatedCostUsd ? ` · est. $${Number(m.estimatedCostUsd).toFixed(4)}` : ''}`,
                  }
                : undefined,
          }));
          setMessages([WELCOME_TURN, ...hydrated]);
          return;
        }
        // Graceful fallback to sessionStorage if no DB messages exist yet
        try {
          const raw = window.sessionStorage.getItem(historyKey);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setMessages(parsed);
              return;
            }
          }
        } catch {
          // Ignore storage errors
        }
        setMessages([WELCOME_TURN]);
      })
      .catch(() => {
        if (!cancelled) setMessages([WELCOME_TURN]);
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, quoteId, board?.id, historyKey]);

  // Abort any in-flight request on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const boardSpecChips = useMemo(() => parseBoardSummary(board), [board]);
  const isBusy = status === 'submitted' || status === 'streaming';

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  };

  const handleClearHistory = async () => {
    if (isBusy) handleStop();
    setMessages([WELCOME_TURN]);
    setStatus('ready');
    try {
      window.sessionStorage.removeItem(historyKey);
    } catch {
      // Ignore storage errors
    }
    if (board?.id) {
      await fetch(
        `/api/ai/conversations?quoteId=${encodeURIComponent(quoteId)}&boardId=${encodeURIComponent(board.id)}`,
        { method: 'DELETE' }
      ).catch(() => {});
    }
  };

  const sendPrompt = async (promptText: string, intent: AiAssistIntent = 'general') => {
    if (!board || isBusy) return;
    const trimmed = promptText.trim();
    if (!trimmed) return;

    const userTurnId = `u-${Date.now()}`;
    const assistantTurnId = `a-${Date.now() + 1}`;
    const retryPayload: RetryPayload = { kind: 'prompt', promptText: trimmed, intent };

    setMessages((prev) => [
      ...prev,
      { id: userTurnId, role: 'user', text: trimmed },
      {
        id: assistantTurnId,
        role: 'assistant',
        text: '',
        isStreaming: true,
        activities: [
          {
            id: 'load_board',
            kind: 'board_analysis',
            label: 'Connecting to estimating assistant',
            state: 'running',
            detail: `Preparing ${board.name} (${board.items.length} items)...`,
          },
        ],
        tool: {
          name: 'Connecting to estimating assistant',
          state: 'running',
          detail: `Preparing ${board.name} (${board.items.length} items)...`,
        },
        retryPayload,
      },
    ]);
    setInput('');
    setStatus('submitted');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch('/api/ai/assist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
        body: JSON.stringify({
          quoteId,
          boardId: board.id,
          prompt: trimmed,
          intent,
          stream: true,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const errMsg = err.error || `Assistant request failed (${res.status}).`;
        setStatus('error');
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantTurnId
              ? {
                  ...m,
                  text: undefined,
                  isStreaming: false,
                  error: errMsg,
                  activities: markRunningActivitiesState(m.activities, 'error', errMsg),
                  tool: { name: 'Analyse board & catalogue', state: 'error', detail: errMsg },
                }
              : m
          )
        );
        return;
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('text/event-stream') || !res.body) {
        const data: AiAssistResponse = await res.json();
        setStatus('ready');
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantTurnId
              ? {
                  ...m,
                  text: undefined,
                  isStreaming: false,
                  data,
                  addedSkus: [],
                  activities: markRunningActivitiesState(m.activities, 'completed'),
                  tool: {
                    name:
                      data.mode === 'openai'
                        ? `${data.model} · Responses API`
                        : 'Deterministic Q2C Analysis',
                    state: 'completed',
                    detail: `${data.telemetry?.totalTokens ?? 0} tokens${
                      data.telemetry?.latencyMs ? ` · ${data.telemetry.latencyMs}ms` : ''
                    }`,
                  },
                }
              : m
          )
        );
        return;
      }

      setStatus('streaming');
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';
      let streamedSummary = '';

      const handleSseBlock = (block: string) => {
        const lines = block.split(/\r?\n/);
        let eventName = 'message';
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        if (dataLines.length === 0) return;

        let parsed: any;
        try {
          parsed = JSON.parse(dataLines.join('\n'));
        } catch {
          return;
        }

        if (eventName === 'activity' && parsed && typeof parsed.id === 'string') {
          const step = parsed as AiActivityStep;
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== assistantTurnId) return m;
              const nextActivities = upsertActivity(m.activities, step);
              const activeStep =
                [...nextActivities].reverse().find((s) => s.state === 'running') || step;
              return {
                ...m,
                activities: nextActivities,
                tool: {
                  name: activeStep.label,
                  state: activeStep.state,
                  detail: activeStep.detail,
                },
              };
            })
          );
        } else if (eventName === 'status') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantTurnId
                ? {
                    ...m,
                    tool: {
                      name: `${parsed.model} (${parsed.tier === 'reasoning' ? 'Complex reasoning' : 'Routine'})`,
                      state: 'running',
                      detail: `Streaming structured analysis for ${board.name}...`,
                    },
                  }
                : m
            )
          );
        } else if (eventName === 'delta' && typeof parsed.delta === 'string') {
          streamedSummary += parsed.delta;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantTurnId
                ? { ...m, text: streamedSummary, isStreaming: true }
                : m
            )
          );
        } else if (eventName === 'result') {
          const data = parsed as AiAssistResponse;
          const t = data.telemetry;
          setStatus('ready');
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantTurnId
                ? {
                    ...m,
                    text: undefined,
                    isStreaming: false,
                    data,
                    addedSkus: [],
                    activities: markRunningActivitiesState(m.activities, 'completed'),
                    tool: {
                      name:
                        data.mode === 'openai'
                          ? `${data.model} · Responses API`
                          : 'Deterministic Q2C Analysis',
                      state: 'completed',
                      detail: [
                        t ? `${t.totalTokens} tokens (${t.inputTokens} in / ${t.outputTokens} out)` : null,
                        t?.latencyMs ? `${t.latencyMs}ms` : null,
                        t?.estimatedCostUsd ? `est. $${t.estimatedCostUsd.toFixed(4)}` : null,
                        `${data.groundedCatalogSuggestions.length} catalogue match${
                          data.groundedCatalogSuggestions.length === 1 ? '' : 'es'
                        }`,
                      ]
                        .filter(Boolean)
                        .join(' · '),
                    },
                  }
                : m
            )
          );
        } else if (eventName === 'cancelled') {
          setStatus('ready');
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantTurnId
                ? {
                    ...m,
                    isStreaming: false,
                    stoppedPartial: Boolean(streamedSummary.trim()),
                    text: streamedSummary.trim() ? streamedSummary : 'Request stopped.',
                    activities: markRunningActivitiesState(
                      m.activities,
                      'aborted',
                      parsed.message || 'Cancelled by estimator.'
                    ),
                    tool: {
                      name: 'Request stopped',
                      state: 'aborted',
                      detail: parsed.message || 'Cancelled by estimator.',
                    },
                  }
                : m
            )
          );
        } else if (eventName === 'error') {
          const errMsg = parsed.error || 'Assistant streaming failed.';
          setStatus('error');
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantTurnId
                ? {
                    ...m,
                    text: streamedSummary.trim() ? streamedSummary : undefined,
                    isStreaming: false,
                    error: errMsg,
                    activities: markRunningActivitiesState(m.activities, 'error', errMsg),
                    tool: { name: 'Analyse board & catalogue', state: 'error', detail: errMsg },
                  }
                : m
            )
          );
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const blocks = sseBuffer.split(/\r?\n\r?\n/);
        sseBuffer = blocks.pop() || '';
        for (const blk of blocks) {
          handleSseBlock(blk);
        }
      }
      if (sseBuffer.trim()) handleSseBlock(sseBuffer);
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantTurnId ? { ...m, isStreaming: false } : m))
      );
      setStatus((cur) => (cur === 'streaming' || cur === 'submitted' ? 'ready' : cur));
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setStatus('ready');
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantTurnId
              ? {
                  ...m,
                  isStreaming: false,
                  stoppedPartial: Boolean(m.text && m.text.trim()),
                  text: m.text && m.text.trim() ? m.text : 'Request stopped.',
                  activities: markRunningActivitiesState(
                    m.activities,
                    'aborted',
                    'Cancelled by estimator before completion.'
                  ),
                  tool: {
                    name: 'Request stopped',
                    state: 'aborted',
                    detail: 'Cancelled by estimator before completion.',
                  },
                }
              : m
          )
        );
      } else {
        const errMsg = 'Network error contacting estimating assistant.';
        setStatus('error');
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantTurnId
              ? {
                  ...m,
                  isStreaming: false,
                  text: m.text && m.text.trim() ? m.text : undefined,
                  error: errMsg,
                  activities: markRunningActivitiesState(m.activities, 'error', errMsg),
                  tool: { name: 'Analyse board & catalogue', state: 'error', detail: errMsg },
                }
              : m
          )
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const sendSldUpload = async (file: File, notesText: string) => {
    if (!board || isBusy) return;

    const userTurnId = `u-${Date.now()}`;
    const assistantTurnId = `a-${Date.now() + 1}`;
    const cleanNotes = notesText.trim();
    const retryPayload: RetryPayload = {
      kind: 'sld',
      promptText: cleanNotes,
      intent: 'extract_spec',
      file,
    };

    setMessages((prev) => [
      ...prev,
      {
        id: userTurnId,
        role: 'user',
        text: cleanNotes || `Extract specification from ${file.name}`,
        attachmentName: file.name,
      },
      {
        id: assistantTurnId,
        role: 'assistant',
        isStreaming: true,
        activities: [
          {
            id: 'sld_upload',
            kind: 'attachment_extract',
            label: `Uploading ${file.name}`,
            state: 'running',
            detail: `${formatFileSize(file.size)} · Preparing SLD inspection for ${board.name}.`,
          },
        ],
        tool: {
          name: `Uploading ${file.name}`,
          state: 'running',
          detail: `Processing ${file.name} (${formatFileSize(file.size)}) for ${board.name}.`,
        },
        retryPayload,
      },
    ]);
    setInput('');
    setAttachedFile(null);
    if (fileRef.current) fileRef.current.value = '';
    setStatus('submitted');

    const controller = new AbortController();
    abortRef.current = controller;

    const applySldResult = (data: any) => {
      const normalized: AiAssistResponse = {
        mode: data.mode || 'deterministic_fallback',
        configured: Boolean(data.configured),
        model: data.model || 'deterministic',
        summary: data.summary,
        explanations: (data.engineeringConcerns || []).map((c: string) => ({
          title: 'Engineering Note',
          detail: c,
          basis: 'board_data',
        })),
        missingItems: [],
        preselectionPatch: data.preselectionPatch || null,
        groundedCatalogSuggestions: data.groundedCatalogSuggestions || [],
        citations: data.citations || [],
        disclaimer: data.disclaimer || 'Advisory only. Confirm all changes before applying.',
      };

      setStatus('ready');
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantTurnId
            ? {
                ...m,
                isStreaming: false,
                data: normalized,
                sldExtraction: data.extraction || undefined,
                sldCached: Boolean(data.cached),
                addedSkus: [],
                activities: markRunningActivitiesState(m.activities, 'completed'),
                tool: {
                  name: `SLD Extraction (${file.name})`,
                  state: 'completed',
                  detail: `${
                    data.extraction?.boards?.length
                      ? `${data.extraction.boards.length} board${data.extraction.boards.length === 1 ? '' : 's'} extracted · `
                      : ''
                  }${normalized.groundedCatalogSuggestions.length} catalogue match${
                    normalized.groundedCatalogSuggestions.length === 1 ? '' : 'es'
                  }${data.cached ? ' · cached' : ''}.`,
                },
              }
            : m
        )
      );
    };

    try {
      const formData = new FormData();
      formData.append('quoteId', quoteId);
      formData.append('boardId', board.id);
      formData.append('file', file);
      if (cleanNotes) formData.append('notes', cleanNotes);

      const res = await fetch('/api/ai/extract-sld', {
        method: 'POST',
        headers: { Accept: 'text/event-stream' },
        body: formData,
        signal: controller.signal,
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const errMsg = data.error || `Could not process uploaded SLD (${res.status}).`;
        setStatus('error');
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantTurnId
              ? {
                  ...m,
                  isStreaming: false,
                  error: errMsg,
                  activities: markRunningActivitiesState(m.activities, 'error', errMsg),
                  tool: { name: 'Extract SLD specification', state: 'error', detail: errMsg },
                }
              : m
          )
        );
        return;
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('text/event-stream') || !res.body) {
        const data = await res.json().catch(() => ({}));
        applySldResult(data);
        return;
      }

      setStatus('streaming');
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantTurnId
            ? {
                ...m,
                activities: upsertActivity(m.activities, {
                  id: 'sld_upload',
                  kind: 'attachment_extract',
                  label: `Uploaded ${file.name}`,
                  state: 'completed',
                  detail: `${formatFileSize(file.size)} received`,
                }),
              }
            : m
        )
      );

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';

      const handleSldSseBlock = (block: string) => {
        const lines = block.split(/\r?\n/);
        let eventName = 'message';
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        if (dataLines.length === 0) return;

        let parsed: any;
        try {
          parsed = JSON.parse(dataLines.join('\n'));
        } catch {
          return;
        }

        if (eventName === 'activity' && parsed && typeof parsed.id === 'string') {
          const step = parsed as AiActivityStep;
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== assistantTurnId) return m;
              const nextActivities = upsertActivity(m.activities, step);
              const activeStep =
                [...nextActivities].reverse().find((s) => s.state === 'running') || step;
              return {
                ...m,
                activities: nextActivities,
                tool: {
                  name: activeStep.label,
                  state: activeStep.state,
                  detail: activeStep.detail,
                },
              };
            })
          );
        } else if (eventName === 'result') {
          applySldResult(parsed);
        } else if (eventName === 'cancelled') {
          setStatus('ready');
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantTurnId
                ? {
                    ...m,
                    isStreaming: false,
                    text: 'SLD extraction stopped.',
                    activities: markRunningActivitiesState(m.activities, 'aborted', parsed.message),
                    tool: {
                      name: 'SLD extraction stopped',
                      state: 'aborted',
                      detail: parsed.message || 'Cancelled by estimator.',
                    },
                  }
                : m
            )
          );
        } else if (eventName === 'error') {
          const errMsg = parsed.error || `Could not process uploaded SLD (${file.name}).`;
          setStatus('error');
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantTurnId
                ? {
                    ...m,
                    isStreaming: false,
                    error: errMsg,
                    activities: markRunningActivitiesState(m.activities, 'error', errMsg),
                    tool: { name: 'Extract SLD specification', state: 'error', detail: errMsg },
                  }
                : m
            )
          );
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const blocks = sseBuffer.split(/\r?\n\r?\n/);
        sseBuffer = blocks.pop() || '';
        for (const blk of blocks) {
          handleSldSseBlock(blk);
        }
      }
      if (sseBuffer.trim()) handleSldSseBlock(sseBuffer);
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantTurnId ? { ...m, isStreaming: false } : m))
      );
      setStatus((cur) => (cur === 'streaming' || cur === 'submitted' ? 'ready' : cur));
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setStatus('ready');
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantTurnId
              ? {
                  ...m,
                  isStreaming: false,
                  text: 'SLD extraction stopped.',
                  activities: markRunningActivitiesState(
                    m.activities,
                    'aborted',
                    'Cancelled by estimator before completion.'
                  ),
                  tool: {
                    name: 'SLD extraction stopped',
                    state: 'aborted',
                    detail: 'Cancelled by estimator before completion.',
                  },
                }
              : m
          )
        );
      } else {
        const errMsg = `Upload failed for ${file.name}.`;
        setStatus('error');
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantTurnId
              ? {
                  ...m,
                  isStreaming: false,
                  error: errMsg,
                  activities: markRunningActivitiesState(m.activities, 'error', errMsg),
                  tool: { name: 'Extract SLD specification', state: 'error', detail: errMsg },
                }
              : m
          )
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!board || isBusy) return;

    if (attachedFile) {
      sendSldUpload(attachedFile, input);
      return;
    }

    const trimmed = input.trim();
    if (!trimmed) return;
    const isSpec = /\b(IP\d{2}|Form\s*\d|\d+kA|\d+A|outdoor|indoor|extract|SLD)\b/i.test(trimmed);
    sendPrompt(trimmed, isSpec ? 'extract_spec' : 'general');
  };

  const handleRetry = (payload: RetryPayload) => {
    if (payload.kind === 'sld' && payload.file) {
      sendSldUpload(payload.file, payload.promptText);
    } else if (payload.kind === 'prompt') {
      sendPrompt(payload.promptText, payload.intent);
    }
  };

  const handleCopySummary = async (turn: ChatTurn) => {
    const text = turn.data?.summary || turn.text;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTurnId(turn.id);
      toast.success('Copied response to clipboard');
      setTimeout(() => setCopiedTurnId((cur) => (cur === turn.id ? null : cur)), 1500);
    } catch {
      toast.error('Could not copy to clipboard');
    }
  };

  const handleConfirmPatch = async (turnId: string, patch: AiPreselectionPatch) => {
    setBusyId(turnId);
    try {
      await onApplyPreselectionPatch(patch);
      setMessages((prev) =>
        prev.map((m) => (m.id === turnId ? { ...m, appliedPatch: true } : m))
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDismissPatch = (turnId: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === turnId ? { ...m, dismissedPatch: true } : m))
    );
  };

  const handleConfirmAddCatalog = async (turnId: string, item: GroundedCatalogSuggestion) => {
    setBusyId(`${turnId}-${item.id}`);
    try {
      await onAddGroundedCatalogItem(item);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === turnId ? { ...m, addedSkus: [...(m.addedSkus || []), item.id] } : m
        )
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        showCloseButton
        aria-label="Estimating Assistant"
        className="q2c-estimating w-[520px] max-w-[96vw] sm:max-w-[520px] p-0 gap-0 bg-card border-l border-border flex flex-col font-sans"
      >
        {/* Header with Active Quote & Board Context */}
        <SheetHeader className="px-5 py-3.5 pr-12 border-b border-border space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <SheetTitle className="text-sm font-semibold text-foreground leading-tight">
                  Estimating Assistant
                </SheetTitle>
                <SheetDescription className="text-[11px] text-muted-foreground truncate">
                  {quoteNumber || 'Quote'}
                  {projectRef ? ` · ${projectRef}` : ''}
                </SheetDescription>
              </div>
            </div>

            {messages.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClearHistory}
                className="h-7 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                title="Clear conversation history"
              >
                <Trash2 className="w-3.5 h-3.5 mr-1" />
                Clear
              </Button>
            )}
          </div>

          {/* Grounded Quote & Board Context Strip */}
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant="secondary"
              className="text-[11px] font-medium bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800/60 rounded-md px-2 py-0.5 tabular-nums"
            >
              {board ? `${board.name} · ${board.items.length} items` : 'No board selected'}
            </Badge>
            {boardSpecChips.map((chip) => (
              <Badge
                key={chip}
                variant="outline"
                className="text-[11px] font-normal text-muted-foreground border-border bg-muted/50 rounded-md px-2 py-0.5 tabular-nums"
              >
                {chip}
              </Badge>
            ))}
          </div>
        </SheetHeader>

        {/* Conversation History */}
        <Conversation>
          {loadingHistory && messages.length <= 1 && (
            <div className="text-xs text-muted-foreground px-1">Loading conversation history...</div>
          )}
          {messages.map((m) => (
            <Message key={m.id} from={m.role}>
              {m.attachmentName && (
                <div className="mb-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-blue-700/60 text-white text-[11px]">
                  <Paperclip className="w-3 h-3 shrink-0" />
                  <span className="truncate max-w-[260px]">{m.attachmentName}</span>
                </div>
              )}

              {m.tool && (
                <div className="mb-2.5">
                  <ToolActivity
                    name={m.tool.name}
                    state={m.tool.state}
                    detail={m.tool.detail}
                    activities={m.activities}
                  />
                </div>
              )}

              {m.error && (
                <AiErrorAlert
                  message={m.error}
                  onRetry={m.retryPayload ? () => handleRetry(m.retryPayload!) : undefined}
                />
              )}

              {m.isStreaming && !m.text && !m.data && !m.error && (
                <StreamingPlaceholder label={m.tool?.detail || m.tool?.name} />
              )}

              {m.text && (
                m.role === 'assistant' ? (
                  <div className="space-y-1.5">
                    <AiMarkdown content={m.text} isStreaming={Boolean(m.isStreaming)} />
                    {m.stoppedPartial && (
                      <p className="text-[11px] text-muted-foreground italic">
                        Stopped before completion. Use Retry to run again.
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="whitespace-pre-wrap">{m.text}</p>
                )
              )}

              {m.data && (
                <div className="space-y-3">
                  <AiMarkdown content={m.data.summary} />

                  {/* Editable Multi-Board SLD Extraction Review */}
                  {m.sldExtraction && board && (
                    <SldExtractionReviewCard
                      extraction={m.sldExtraction}
                      cached={m.sldCached}
                      targetBoardName={board.name}
                      onApplyPreselectionPatch={onApplyPreselectionPatch}
                      onAddCatalogItem={(item, qty) => onAddGroundedCatalogItem(item, qty)}
                      onApproveSldBoard={onApproveSldBoard}
                    />
                  )}

                  {/* Verified Deterministic Cost Summary */}
                  {m.data.costSummary && m.data.costSummary.sellPriceRounded > 0 && (
                    <div className="bg-muted/50 border border-border rounded-lg p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-foreground/85">
                          Authoritative Board Pricing
                        </span>
                        <Badge
                          variant="outline"
                          className="text-[10px] font-medium px-1.5 py-0 border-border bg-card text-muted-foreground"
                        >
                          Deterministic
                        </Badge>
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] tabular-nums">
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>Sell (ex-GST)</span>
                          <span className="font-semibold text-foreground">
                            {formatCurrency(m.data.costSummary.sellPriceRounded)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>Material</span>
                          <span className="font-medium text-foreground">
                            {formatCurrency(m.data.costSummary.materialCost)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>Labour</span>
                          <span className="font-medium text-foreground">
                            {m.data.costSummary.labourHours.toFixed(1)}h ·{' '}
                            {formatCurrency(m.data.costSummary.labourCost)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>Eff. Margin</span>
                          <span className="font-medium text-foreground">
                            {(m.data.costSummary.effectiveMarginPct * 100).toFixed(1)}%
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Structured Findings: Confirmed, Possible Omissions, Insufficient Information */}
                  {Array.isArray(m.data.findings) && m.data.findings.length > 0 && (
                    <div className="space-y-1.5">
                      {m.data.findings.map((finding, idx) => {
                        const isConfirmed = finding.status === 'confirmed';
                        const isOmission = finding.status === 'possible_omission';
                        const statusLabel = isConfirmed
                          ? 'Confirmed'
                          : isOmission
                          ? 'Possible Omission'
                          : 'Insufficient Info';
                        const statusClass = isConfirmed
                          ? 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                          : isOmission
                          ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                          : 'border-input bg-muted text-foreground/85';
                        const basisLabel =
                          finding.basis === 'q2c_rule'
                            ? 'Q2C Rule'
                            : finding.basis === 'pricing_calc'
                            ? 'Pricing Calc'
                            : finding.basis === 'catalog_record'
                            ? 'Catalogue'
                            : 'Board Data';
                        return (
                          <div
                            key={`${finding.title}-${idx}`}
                            className="bg-card border border-border rounded-lg p-2.5 space-y-1.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground min-w-0">
                                {isConfirmed ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                ) : isOmission ? (
                                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                ) : (
                                  <HelpCircle className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                                )}
                                <span className="leading-snug">{finding.title}</span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] font-medium px-1.5 py-0 ${statusClass}`}
                                >
                                  {statusLabel}
                                </Badge>
                                <Badge
                                  variant="outline"
                                  className="text-[10px] font-normal px-1.5 py-0 border-border bg-muted/50 text-muted-foreground"
                                >
                                  {basisLabel}
                                </Badge>
                              </div>
                            </div>
                            <p className="text-xs text-muted-foreground leading-relaxed">
                              {finding.detail}
                            </p>
                            {finding.navigation && onNavigateToTarget && (
                              <div className="pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => onNavigateToTarget(finding.navigation!)}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 dark:text-blue-300 hover:text-blue-900 dark:text-blue-300 hover:underline"
                                >
                                  <span>{finding.navigation.label}</span>
                                  <ArrowUpRight className="w-3 h-3" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* AI Suggestion: Preselection Autofill (hidden when editable SLD review card handles it) */}
                  {!m.sldExtraction && m.data.preselectionPatch && !m.dismissedPatch && (
                    <ToolConfirmation
                      title="Proposed Board Setup Update"
                      description="Confirm to update preselection fields and re-sync automatic items."
                      badgeLabel="AI Suggestion"
                      confirmLabel={m.appliedPatch ? 'Applied' : 'Apply to Board Setup'}
                      applied={Boolean(m.appliedPatch)}
                      busy={busyId === m.id}
                      onConfirm={() =>
                        !m.appliedPatch &&
                        handleConfirmPatch(m.id, m.data!.preselectionPatch!)
                      }
                      onDismiss={() => handleDismissPatch(m.id)}
                    >
                      <div className="flex flex-wrap gap-1.5">
                        {Object.entries(m.data.preselectionPatch).map(([k, v]) => (
                          <Badge
                            key={k}
                            variant="secondary"
                            className="text-[11px] font-normal px-2 py-0.5 rounded bg-muted text-foreground tabular-nums"
                          >
                            <strong className="font-semibold mr-1">{k}:</strong>
                            {String(v)}
                          </Badge>
                        ))}
                      </div>
                    </ToolConfirmation>
                  )}

                  {/* Verified Catalogue Matches (hidden when SLD review card shows per-device matches) */}
                  {!m.sldExtraction && m.data.groundedCatalogSuggestions.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-foreground/85">
                          <Database className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Matched Chadwick Catalogue</span>
                        </span>
                        <Badge
                          variant="outline"
                          className="text-[10px] font-medium px-1.5 py-0 border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                        >
                          Verified Catalogue
                        </Badge>
                      </div>
                      {m.data.groundedCatalogSuggestions.map((catItem) => {
                        const alreadyAdded = m.addedSkus?.includes(catItem.id);
                        return (
                          <div
                            key={catItem.id}
                            className="bg-card border border-emerald-200/80 dark:border-emerald-800/60 rounded-lg p-2.5 flex items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-foreground truncate">
                                {catItem.description}
                              </div>
                              <div className="text-[11px] text-muted-foreground tabular-nums mt-0.5">
                                {catItem.partNumber} · {formatCurrency(catItem.unitPrice)} ·{' '}
                                {catItem.labourHours}h
                              </div>
                              {catItem.reason && (
                                <div className="text-[11px] text-muted-foreground mt-0.5 truncate" title={catItem.reason}>
                                  {catItem.reason}
                                </div>
                              )}
                              {catItem.matchStatus === 'review' && (
                                <div role="note" className="text-[11px] font-medium text-amber-800 dark:text-amber-300 mt-0.5">Needs review before use</div>
                              )}
                              {catItem.lifecycleWarning && (
                                <div role="note" className="text-[11px] font-medium text-amber-800 dark:text-amber-300 mt-0.5">{catItem.lifecycleWarning}</div>
                              )}
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              disabled={alreadyAdded || busyId === `${m.id}-${catItem.id}`}
                              onClick={() => handleConfirmAddCatalog(m.id, catItem)}
                              className={
                                alreadyAdded
                                  ? 'h-7 px-2.5 text-xs bg-emerald-600 text-white hover:bg-emerald-600 shrink-0'
                                  : 'h-7 px-2.5 text-xs bg-primary text-primary-foreground hover:bg-[var(--brand-action-hover)] shrink-0'
                              }
                            >
                              {alreadyAdded ? (
                                <>
                                  <Check className="w-3 h-3 mr-1" />
                                  Added
                                </>
                              ) : (
                                <>
                                  <Plus className="w-3 h-3 mr-1" />
                                  Add
                                </>
                              )}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Deterministic Explanations & Engineering Notes (shown when structured findings absent) */}
                  {(!m.data.findings || m.data.findings.length === 0) && m.data.explanations.length > 0 && (
                    <div className="space-y-1.5">
                      {m.data.explanations.map((exp, idx) => (
                        <div
                          key={idx}
                          className="bg-card border border-border rounded-lg p-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground min-w-0">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span className="truncate">{exp.title}</span>
                            </div>
                            <Badge
                              variant="outline"
                              className="text-[10px] font-normal px-1.5 py-0 border-border bg-muted/50 text-muted-foreground shrink-0"
                            >
                              {exp.basis === 'q2c_rule' ? 'Q2C Rule' : 'Board Data'}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground mt-1">{exp.detail}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* AI Suggestion: Missing-Item Checks */}
                  {m.data.missingItems.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-foreground/85">
                          Missing-Item Checks
                        </span>
                        <Badge
                          variant="outline"
                          className="text-[10px] font-medium px-1.5 py-0 border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300"
                        >
                          AI Suggestion
                        </Badge>
                      </div>
                      {m.data.missingItems.map((sug, idx) => (
                        <div
                          key={idx}
                          className="bg-card border border-amber-200 dark:border-amber-800/60 rounded-lg p-2.5 flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span>{sug.title}</span>
                            </div>
                            <p className="text-xs text-muted-foreground mt-0.5">{sug.reason}</p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {sug.targetCategoryId && onNavigateToTarget && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  onNavigateToTarget({
                                    stage: 'estimating',
                                    categoryId: sug.targetCategoryId,
                                    label: `Open ${sug.targetCategoryId?.replace(/_/g, ' ')}`,
                                  })
                                }
                                className="h-7 px-2 text-xs text-blue-700 dark:text-blue-300 hover:text-blue-900 dark:text-blue-300 hover:bg-blue-50 dark:bg-blue-950/40"
                              >
                                <ArrowUpRight className="w-3 h-3 mr-0.5" />
                                Section
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => onOpenCatalogForSuggestion(sug)}
                              className="h-7 px-2.5 text-xs border-input text-foreground hover:bg-muted/60 shrink-0"
                            >
                              <Search className="w-3 h-3 mr-1" />
                              Browse
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Collapsible Sources */}
                  {m.data.citations && m.data.citations.length > 0 && (
                    <Sources count={m.data.citations.length}>
                      {m.data.citations.map((cit, idx) => (
                        <Source
                          key={idx}
                          referenceCode={cit.referenceCode}
                          title={cit.title}
                          note={cit.note}
                        />
                      ))}
                    </Sources>
                  )}

                  <Separator />
                  <p className="text-[11px] text-muted-foreground">{m.data.disclaimer}</p>
                </div>
              )}

              {/* Message Actions (Copy & Retry) on completed assistant turns */}
              {m.role === 'assistant' && m.id !== 'welcome' && m.tool?.state !== 'running' && (
                <MessageActions>
                  {(m.data?.summary || m.text) && (
                    <MessageAction
                      label="Copy response"
                      onClick={() => handleCopySummary(m)}
                    >
                      {copiedTurnId === m.id ? (
                        <Check className="w-3 h-3 mr-1 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3 mr-1" />
                      )}
                      {copiedTurnId === m.id ? 'Copied' : 'Copy'}
                    </MessageAction>
                  )}
                  {m.retryPayload && (
                    <MessageAction
                      label="Retry request"
                      disabled={isBusy}
                      onClick={() => handleRetry(m.retryPayload!)}
                    >
                      <RotateCcw className="w-3 h-3 mr-1" />
                      Retry
                    </MessageAction>
                  )}
                </MessageActions>
              )}
            </Message>
          ))}
        </Conversation>

        {/* Footer: Suggested Prompts + Official InputGroup Prompt Composer */}
        <div className="p-4 border-t border-border bg-card space-y-2.5">
          <Suggestions>
            <Suggestion
              disabled={isBusy || !board}
              suggestion="Review compatibility & omissions"
              onClick={() =>
                sendPrompt(
                  `Review ${board?.name} configuration, compatibility and possible omissions`,
                  'compatibility'
                )
              }
            />
            <Suggestion
              disabled={isBusy || !board}
              suggestion="Break down board cost"
              onClick={() =>
                sendPrompt(
                  `Break down the cost, uplift, labour and margin on ${board?.name}`,
                  'cost_breakdown'
                )
              }
            />
            <Suggestion
              disabled={isBusy || !board}
              suggestion="Explain auto rules"
              onClick={() =>
                sendPrompt(
                  `Explain the automatic items and dependencies on ${board?.name}`,
                  'explain'
                )
              }
            />
          </Suggestions>

          <PromptInput onSubmit={handleSubmit}>
            {attachedFile && (
              <PromptInputAttachments>
                <PromptInputAttachment
                  name={attachedFile.name}
                  sizeLabel={formatFileSize(attachedFile.size)}
                  disabled={isBusy}
                  onRemove={() => {
                    setAttachedFile(null);
                    if (fileRef.current) fileRef.current.value = '';
                  }}
                />
              </PromptInputAttachments>
            )}

            <PromptInputTextarea
              value={input}
              disabled={!board || isBusy}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder={
                attachedFile
                  ? 'Add optional notes for SLD extraction, then press Send...'
                  : 'Paste SLD/spec text, or ask about rules and missing items...'
              }
            />

            <PromptInputToolbar>
              <div className="flex items-center gap-1">
                <input
                  ref={fileRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const selected = e.target.files?.[0];
                    if (selected) setAttachedFile(selected);
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isBusy || !board}
                  onClick={() => fileRef.current?.click()}
                  className="h-7 px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <Paperclip className="w-3.5 h-3.5 mr-1" />
                  <span>Attach SLD</span>
                </Button>
              </div>

              <PromptInputSubmit
                status={status}
                disabled={(!input.trim() && !attachedFile) || !board}
                onStop={handleStop}
              />
            </PromptInputToolbar>
          </PromptInput>
        </div>
      </SheetContent>
    </Sheet>
  );
}
