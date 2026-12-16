'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpIcon,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  FileTextIcon,
  HelpCircle,
  PaperclipIcon,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  SquareIcon,
  Trash2,
  XIcon,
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
  activityDetail,
  activityTitle,
  buildSuggestions,
  createSseParser,
  friendlyAssistantError,
  retryPromptFor,
  type AiActivityStep,
} from '@/lib/ai-presentation';
import { Markdown } from '@/components/markdown';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from '@/components/ui/attachment';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Button } from '@/components/ui/button';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '@/components/ui/input-group';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item';
import { Message, MessageContent, MessageFooter } from '@/components/ui/message';
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace';
import { formatCurrency } from '@/lib/utils';
import SldExtractionReviewCard from './SldExtractionReviewCard';
import type { SldExtractedBoard, SldExtractionDocument } from '@/lib/sld-requirements-model';

type PromptStatus = 'ready' | 'submitted' | 'streaming' | 'error';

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
  state: AiActivityStep['state'],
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

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function intentFor(prompt: string): AiAssistIntent {
  return /\b(IP\d{2}|Form\s*\d|\d+kA|\d+A|outdoor|indoor|extract|SLD)\b/i.test(prompt)
    ? 'extract_spec'
    : 'general';
}

function ActivityTrace({ steps, running }: { steps: AiActivityStep[]; running: boolean }) {
  const [open, setOpen] = useState<boolean>();
  const current = [...steps].reverse().find((step) => step.state === 'running');
  const failed = !running && steps.some((step) => step.state === 'error');

  return (
    <Trace>
      <TraceCollapsible open={open ?? running} onOpenChange={setOpen}>
        <TraceCollapsibleTrigger>
          <TraceLine status={running ? 'running' : undefined}>
            <TraceIcon>
              {running ? <Spinner /> : failed ? <AlertCircle /> : <CheckCircle2 />}
            </TraceIcon>
            <TraceTitle>
              {running
                ? current
                  ? activityTitle(current)
                  : 'Working'
                : `${steps.length} processing ${steps.length === 1 ? 'step' : 'steps'}`}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="space-y-2">
          {steps.map((step) => {
            const detail = activityDetail(step);
            return (
              <div key={step.id}>
                <TraceLine status={step.state === 'error' ? 'error' : undefined}>
                  <TraceTitle>
                    {activityTitle(step)}
                    {step.state === 'aborted' ? ' (stopped)' : ''}
                  </TraceTitle>
                </TraceLine>
                {detail && <p className="text-xs tabular-nums">{detail}</p>}
                {step.items && step.items.length > 0 && (
                  <p className="text-xs">{step.items.slice(0, 6).join(' · ')}</p>
                )}
              </div>
            );
          })}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

function MessageAction({
  label,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={label} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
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

  const historyKey = `q2c_ai_history_v2:${quoteId}:${board?.id || 'none'}`;

  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const inFlightHistoryKeyRef = useRef<string | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Load database-backed conversation history scoped to authorised user, quote and board
  useEffect(() => {
    if (!isOpen || !board?.id) return;
    // Reopening during a reply must not replace the turn that is still streaming.
    if (abortRef.current && inFlightHistoryKeyRef.current === historyKey) return;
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
            stoppedPartial: m.status === 'cancelled',
          }));
          setMessages(hydrated);
          return;
        }
        // Graceful fallback to sessionStorage if no DB messages exist yet
        try {
          const raw = window.sessionStorage.getItem(historyKey);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setMessages(parsed.filter((turn: ChatTurn) => turn.id !== 'welcome'));
              return;
            }
          }
        } catch {
          // Ignore storage errors
        }
        setMessages([]);
      })
      .catch(() => {
        if (!cancelled) setMessages([]);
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

  const isBusy = status === 'submitted' || status === 'streaming';

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  };

  const handleClearHistory = async () => {
    if (isBusy) handleStop();
    setMessages([]);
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
        retryPayload,
      },
    ]);
    setInput('');
    setStatus('submitted');

    const controller = new AbortController();
    abortRef.current = controller;
    inFlightHistoryKeyRef.current = historyKey;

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
                  error: friendlyAssistantError(errMsg),
                  activities: markRunningActivitiesState(m.activities, 'error', friendlyAssistantError(errMsg)),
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
                }
              : m
          )
        );
        return;
      }

      setStatus('streaming');
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let streamedSummary = '';
      let settled = false;

      const handleEvent = (eventName: string, parsed: any) => {
        if (['result', 'cancelled', 'error'].includes(eventName)) settled = true;
        if (eventName === 'activity' && parsed && typeof parsed.id === 'string') {
          const step = parsed as AiActivityStep;
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== assistantTurnId) return m;
              return { ...m, activities: upsertActivity(m.activities, step) };
            })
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
                    error: friendlyAssistantError(errMsg),
                    activities: markRunningActivitiesState(m.activities, 'error', friendlyAssistantError(errMsg)),
                    tool: { name: 'Analyse board & catalogue', state: 'error', detail: errMsg },
                  }
                : m
            )
          );
        }
      };

      const parser = createSseParser(handleEvent);
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        parser.push(decoder.decode(value, { stream: true }));
      }
      parser.flush();
      if (!settled) {
        const errMsg = 'The response ended early. Please retry.';
        setStatus('error');
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantTurnId
              ? {
                  ...m,
                  isStreaming: false,
                  error: errMsg,
                  activities: markRunningActivitiesState(m.activities, 'error', errMsg),
                }
              : m
          )
        );
      }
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
                  error: friendlyAssistantError(errMsg),
                  activities: markRunningActivitiesState(m.activities, 'error', friendlyAssistantError(errMsg)),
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
        retryPayload,
      },
    ]);
    setInput('');
    setAttachedFile(null);
    if (fileRef.current) fileRef.current.value = '';
    setStatus('submitted');

    const controller = new AbortController();
    abortRef.current = controller;
    inFlightHistoryKeyRef.current = historyKey;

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
                  error: friendlyAssistantError(errMsg),
                  activities: markRunningActivitiesState(m.activities, 'error', friendlyAssistantError(errMsg)),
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
      let settled = false;

      const handleSldEvent = (eventName: string, parsed: any) => {
        if (['result', 'cancelled', 'error'].includes(eventName)) settled = true;
        if (eventName === 'activity' && parsed && typeof parsed.id === 'string') {
          const step = parsed as AiActivityStep;
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== assistantTurnId) return m;
              return { ...m, activities: upsertActivity(m.activities, step) };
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
                    error: friendlyAssistantError(errMsg),
                    activities: markRunningActivitiesState(m.activities, 'error', friendlyAssistantError(errMsg)),
                    tool: { name: 'Extract SLD specification', state: 'error', detail: errMsg },
                  }
                : m
            )
          );
        }
      };

      const parser = createSseParser(handleSldEvent);
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        parser.push(decoder.decode(value, { stream: true }));
      }
      parser.flush();
      if (!settled) {
        const errMsg = 'The response ended early. Please retry.';
        setStatus('error');
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantTurnId
              ? {
                  ...m,
                  isStreaming: false,
                  error: errMsg,
                  activities: markRunningActivitiesState(m.activities, 'error', errMsg),
                }
              : m
          )
        );
      }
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
                  error: friendlyAssistantError(errMsg),
                  activities: markRunningActivitiesState(m.activities, 'error', friendlyAssistantError(errMsg)),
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
    sendPrompt(trimmed, intentFor(trimmed));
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

  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
  const suggestions = board
    ? buildSuggestions({
        boardName: board.name,
        itemCount: board.items.length,
        missingItemCount: lastAssistant?.data?.missingItems.length ?? 0,
      })
    : [];

  const retryFor = (turn: ChatTurn, index: number): RetryPayload | undefined => {
    if (turn.retryPayload) return turn.retryPayload;
    const promptText = retryPromptFor(messages, index);
    return promptText ? { kind: 'prompt', promptText, intent: intentFor(promptText) } : undefined;
  };

  const renderResult = (m: ChatTurn, data: AiAssistResponse) => (
    <>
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

      {data.costSummary && data.costSummary.sellPriceRounded > 0 && (
        <section className="space-y-1.5">
          <h3 className="text-xs font-semibold">Authoritative Board Pricing</h3>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs tabular-nums">
            {[
              ['Sell (ex-GST)', formatCurrency(data.costSummary.sellPriceRounded)],
              ['Material', formatCurrency(data.costSummary.materialCost)],
              [
                'Labour',
                `${data.costSummary.labourHours.toFixed(1)}h · ${formatCurrency(data.costSummary.labourCost)}`,
              ],
              ['Eff. Margin', `${(data.costSummary.effectiveMarginPct * 100).toFixed(1)}%`],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {Array.isArray(data.findings) && data.findings.length > 0 && (
        <ul className="space-y-2.5">
          {data.findings.map((finding, idx) => {
            const isConfirmed = finding.status === 'confirmed';
            const isOmission = finding.status === 'possible_omission';
            const statusLabel = isConfirmed
              ? 'Confirmed'
              : isOmission
                ? 'Possible Omission'
                : 'Insufficient Info';
            const basisLabel =
              finding.basis === 'q2c_rule'
                ? 'Q2C Rule'
                : finding.basis === 'pricing_calc'
                  ? 'Pricing Calc'
                  : finding.basis === 'catalog_record'
                    ? 'Catalogue'
                    : 'Board Data';
            const StatusIcon = isConfirmed ? CheckCircle2 : isOmission ? AlertTriangle : HelpCircle;
            return (
              <li key={`${finding.title}-${idx}`} className="flex gap-2">
                <StatusIcon
                  aria-hidden="true"
                  className={`mt-0.5 size-4 shrink-0 ${
                    isConfirmed
                      ? 'text-emerald-600 dark:text-emerald-300'
                      : isOmission
                        ? 'text-amber-600 dark:text-amber-300'
                        : 'text-muted-foreground'
                  }`}
                />
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium">{finding.title}</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">{finding.detail}</p>
                  <p className="text-xs text-muted-foreground">
                    {statusLabel} · {basisLabel}
                    {finding.navigation && onNavigateToTarget && (
                      <Button
                        type="button"
                        variant="link"
                        size="xs"
                        onClick={() => onNavigateToTarget(finding.navigation!)}
                      >
                        {finding.navigation.label}
                        <ArrowUpRight />
                      </Button>
                    )}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Proposed board setup: confirmation-gated (hidden when the SLD review handles it) */}
      {!m.sldExtraction && data.preselectionPatch && !m.dismissedPatch && (
        <Item variant="outline" size="sm">
          <ItemContent>
            <ItemTitle>Proposed board setup update</ItemTitle>
            <ItemDescription className="line-clamp-none tabular-nums">
              {Object.entries(data.preselectionPatch)
                .map(([key, value]) => `${key}: ${String(value)}`)
                .join(' · ')}
            </ItemDescription>
          </ItemContent>
          <ItemActions>
            {!m.appliedPatch && (
              <Button type="button" variant="ghost" size="sm" onClick={() => handleDismissPatch(m.id)}>
                Dismiss
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={m.appliedPatch || busyId === m.id}
              onClick={() => handleConfirmPatch(m.id, data.preselectionPatch!)}
            >
              {busyId === m.id ? <Spinner /> : m.appliedPatch ? <Check /> : null}
              {m.appliedPatch ? 'Applied' : 'Apply to Board Setup'}
            </Button>
          </ItemActions>
        </Item>
      )}

      {!m.sldExtraction && data.groundedCatalogSuggestions.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold">Catalogue matches</h3>
          <ItemGroup className="gap-2">
            {data.groundedCatalogSuggestions.map((catItem) => {
              const alreadyAdded = m.addedSkus?.includes(catItem.id);
              const adding = busyId === `${m.id}-${catItem.id}`;
              return (
                <Item key={catItem.id} role="listitem" variant="outline" size="sm" className="flex-nowrap">
                  <ItemContent className="min-w-0 gap-0.5">
                    <ItemTitle className="w-full">{catItem.description}</ItemTitle>
                    <ItemDescription className="line-clamp-none text-xs tabular-nums">
                      {catItem.partNumber} · {formatCurrency(catItem.unitPrice)} · {catItem.labourHours}h
                    </ItemDescription>
                    {catItem.reason && (
                      <p className="text-xs text-muted-foreground">{catItem.reason}</p>
                    )}
                    {catItem.matchStatus === 'review' && (
                      <p role="note" className="text-xs font-medium text-amber-800 dark:text-amber-300">
                        Needs review before use
                      </p>
                    )}
                    {catItem.lifecycleWarning && (
                      <p role="note" className="text-xs font-medium text-amber-800 dark:text-amber-300">
                        {catItem.lifecycleWarning}
                      </p>
                    )}
                  </ItemContent>
                  <ItemActions>
                    <Button
                      type="button"
                      size="sm"
                      variant={alreadyAdded ? 'secondary' : 'outline'}
                      disabled={alreadyAdded || adding}
                      onClick={() => handleConfirmAddCatalog(m.id, catItem)}
                    >
                      {adding ? <Spinner /> : alreadyAdded ? <Check /> : <Plus />}
                      {alreadyAdded ? 'Added' : 'Add'}
                    </Button>
                  </ItemActions>
                </Item>
              );
            })}
          </ItemGroup>
        </section>
      )}

      {(!data.findings || data.findings.length === 0) && data.explanations.length > 0 && (
        <ul className="space-y-2">
          {data.explanations.map((exp, idx) => (
            <li key={idx}>
              <p className="font-medium">{exp.title}</p>
              <p className="text-xs text-muted-foreground">{exp.detail}</p>
            </li>
          ))}
        </ul>
      )}

      {data.missingItems.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold">Suggested missing-item checks</h3>
          <ItemGroup className="gap-2">
            {data.missingItems.map((sug, idx) => (
              <Item key={idx} role="listitem" variant="outline" size="sm">
                <ItemContent>
                  <ItemTitle>{sug.title}</ItemTitle>
                  <ItemDescription className="line-clamp-none text-xs">{sug.reason}</ItemDescription>
                </ItemContent>
                <ItemActions>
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
                    >
                      <ArrowUpRight />
                      Section
                    </Button>
                  )}
                  <Button type="button" variant="outline" size="sm" onClick={() => onOpenCatalogForSuggestion(sug)}>
                    <Search />
                    Browse
                  </Button>
                </ItemActions>
              </Item>
            ))}
          </ItemGroup>
        </section>
      )}

      {data.citations && data.citations.length > 0 && (
        <Trace>
          <TraceCollapsible>
            <TraceCollapsibleTrigger>
              <TraceLine>
                <TraceTitle>
                  Used {data.citations.length} {data.citations.length === 1 ? 'source' : 'sources'}
                </TraceTitle>
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent className="space-y-2">
              {data.citations.map((cit, idx) => (
                <div key={idx} className="text-xs">
                  <p className="font-medium text-foreground">
                    {cit.referenceCode} · {cit.title}
                  </p>
                  {cit.note && <p>{cit.note}</p>}
                </div>
              ))}
            </TraceCollapsibleContent>
          </TraceCollapsible>
        </Trace>
      )}

      <p className="text-xs text-muted-foreground">{data.disclaimer}</p>
    </>
  );

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        showCloseButton
        aria-label="Estimating Assistant"
        className="q2c-estimating w-[520px] max-w-[96vw] sm:max-w-[520px] p-0 gap-0 bg-card border-l border-border flex flex-col font-sans"
      >
        <TooltipProvider delayDuration={200}>
          <SheetHeader className="flex-row items-center justify-between gap-2 border-b border-border px-5 py-3 pr-12">
            <Sparkles aria-hidden="true" className="size-4 shrink-0 text-[var(--brand-chadwick)]" />
            <div className="min-w-0 flex-1">
              <SheetTitle className="text-sm font-semibold">Estimating Assistant</SheetTitle>
              <SheetDescription className="text-xs tabular-nums">
                {[
                  quoteNumber || 'Quote',
                  projectRef,
                  board ? `${board.name} (${board.items.length} items)` : 'No board selected',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </SheetDescription>
            </div>
            {messages.length > 0 && (
              <MessageAction label="Clear conversation history" onClick={handleClearHistory}>
                <Trash2 />
              </MessageAction>
            )}
          </SheetHeader>

          <MessageScrollerProvider autoScroll defaultScrollPosition="end">
            <MessageScroller className="flex-1">
              <MessageScrollerViewport>
                <MessageScrollerContent aria-busy={isBusy} className="gap-6 px-5 py-4">
                  {messages.length === 0 && (
                    <div className="m-auto flex max-w-xs flex-col items-center gap-2 text-center text-sm text-muted-foreground">
                      {loadingHistory ? (
                        <Spinner aria-label="Loading conversation history" />
                      ) : (
                        <p>
                          Ask about this board, paste specification text, or attach an SLD. Changes
                          need your confirmation.
                        </p>
                      )}
                    </div>
                  )}
                  {messages.map((m, index) => {
                    if (m.role === 'user') {
                      const reply = messages[index + 1];
                      return (
                        <MessageScrollerItem key={m.id} messageId={m.id} scrollAnchor>
                          <Message align="end">
                            <MessageContent className="gap-2">
                              {m.attachmentName && (
                                <Attachment
                                  size="sm"
                                  state={reply?.isStreaming ? 'processing' : reply?.error ? 'error' : 'done'}
                                >
                                  <AttachmentMedia>
                                    <FileTextIcon />
                                  </AttachmentMedia>
                                  <AttachmentContent>
                                    <AttachmentTitle>{m.attachmentName}</AttachmentTitle>
                                  </AttachmentContent>
                                </Attachment>
                              )}
                              <Bubble align="end" variant="muted">
                                <BubbleContent className="whitespace-pre-wrap">{m.text}</BubbleContent>
                              </Bubble>
                            </MessageContent>
                          </Message>
                        </MessageScrollerItem>
                      );
                    }

                    const reply = m.data?.summary ?? m.text;
                    const retry = retryFor(m, index);
                    const isLast = index === messages.length - 1;
                    return (
                      <MessageScrollerItem key={m.id} messageId={m.id}>
                        <Message className="animate-in fade-in slide-in-from-bottom-1 duration-200 motion-reduce:animate-none">
                          <MessageContent className="gap-3">
                            {m.activities && m.activities.length > 0 ? (
                              <ActivityTrace steps={m.activities} running={Boolean(m.isStreaming)} />
                            ) : (
                              m.isStreaming && !reply && <Spinner aria-label="Waiting for the assistant" />
                            )}

                            {reply && (
                              <Markdown isStreaming={Boolean(m.isStreaming)}>{reply}</Markdown>
                            )}

                            {m.stoppedPartial && !m.isStreaming && (
                              <p className="text-xs text-muted-foreground">Stopped before completion.</p>
                            )}

                            {m.error && (
                              <Alert variant="destructive">
                                <AlertCircle />
                                <AlertDescription>{m.error}</AlertDescription>
                              </Alert>
                            )}

                            {m.data && renderResult(m, m.data)}

                            {!m.isStreaming && (reply || retry) && (
                              <MessageFooter
                                className={`px-0 ${
                                  isLast
                                    ? ''
                                    : 'opacity-0 transition-opacity group-hover/message:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100'
                                }`}
                              >
                                {reply && (
                                  <MessageAction
                                    label={copiedTurnId === m.id ? 'Copied' : 'Copy response'}
                                    onClick={() => handleCopySummary(m)}
                                  >
                                    {copiedTurnId === m.id ? <Check /> : <Copy />}
                                  </MessageAction>
                                )}
                                {retry && (
                                  <MessageAction
                                    label="Retry request"
                                    disabled={isBusy}
                                    onClick={() => handleRetry(retry)}
                                  >
                                    <RotateCcw />
                                  </MessageAction>
                                )}
                              </MessageFooter>
                            )}
                          </MessageContent>
                        </Message>
                      </MessageScrollerItem>
                    );
                  })}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          </MessageScrollerProvider>

          <div className="space-y-2 px-4 pb-4 pt-2">
            {!isBusy && suggestions.length > 0 && (
              <div className="flex gap-2 overflow-x-auto scroll-fade-x scrollbar-none">
                {suggestions.map((suggestion) => (
                  <Button
                    key={suggestion.label}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={() => sendPrompt(suggestion.prompt, suggestion.intent)}
                  >
                    {suggestion.label}
                  </Button>
                ))}
              </div>
            )}

            <form ref={formRef} onSubmit={handleSubmit}>
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => {
                  const selected = e.target.files?.[0];
                  if (selected) setAttachedFile(selected);
                }}
              />
              <InputGroup>
                {attachedFile && (
                  <InputGroupAddon align="block-start" className="flex-wrap">
                    <Attachment size="sm">
                      <AttachmentMedia>
                        <FileTextIcon />
                      </AttachmentMedia>
                      <AttachmentContent>
                        <AttachmentTitle>{attachedFile.name}</AttachmentTitle>
                        <AttachmentDescription>{formatFileSize(attachedFile.size)}</AttachmentDescription>
                      </AttachmentContent>
                      <AttachmentActions>
                        <AttachmentAction
                          type="button"
                          aria-label={`Remove attachment ${attachedFile.name}`}
                          onClick={() => {
                            setAttachedFile(null);
                            if (fileRef.current) fileRef.current.value = '';
                          }}
                        >
                          <XIcon />
                        </AttachmentAction>
                      </AttachmentActions>
                    </Attachment>
                  </InputGroupAddon>
                )}
                <InputGroupTextarea
                  value={input}
                  disabled={!board}
                  aria-label="Message the estimating assistant"
                  className="max-h-36 min-h-14"
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      formRef.current?.requestSubmit();
                    }
                  }}
                  placeholder={
                    attachedFile ? 'Optional notes for SLD extraction' : 'Ask about this board or paste spec text'
                  }
                />
                <InputGroupAddon align="block-end">
                  <InputGroupButton
                    type="button"
                    size="icon-sm"
                    variant="outline"
                    className="rounded-full"
                    aria-label="Attach SLD"
                    disabled={isBusy || !board}
                    onClick={() => fileRef.current?.click()}
                  >
                    <PaperclipIcon />
                  </InputGroupButton>
                  {/* Distinct keys: clicking Stop must not turn the same node into a submit button. */}
                  {isBusy ? (
                    <InputGroupButton
                      key="stop"
                      type="button"
                      size="icon-sm"
                      variant="default"
                      className="ml-auto rounded-full"
                      aria-label="Stop"
                      onClick={handleStop}
                    >
                      <SquareIcon className="fill-current" />
                    </InputGroupButton>
                  ) : (
                    <InputGroupButton
                      key="send"
                      type="submit"
                      size="icon-sm"
                      variant="default"
                      className="ml-auto rounded-full"
                      aria-label="Send"
                      disabled={(!input.trim() && !attachedFile) || !board}
                    >
                      <ArrowUpIcon />
                    </InputGroupButton>
                  )}
                </InputGroupAddon>
              </InputGroup>
            </form>
          </div>
        </TooltipProvider>
      </SheetContent>
    </Sheet>
  );
}
