'use client';

import React, { useState, useRef } from 'react';
import { Sparkles, X, CheckCircle2, AlertTriangle, Search, FileUp, Plus } from 'lucide-react';
import type { Board } from '@/context/QuoteContext';
import type {
  AiAssistResponse,
  AiAssistIntent,
  AiMissingItemSuggestion,
  AiPreselectionPatch,
  GroundedCatalogSuggestion,
} from '@/lib/ai-assistant';
import {
  Conversation,
  Message,
  Suggestions,
  Suggestion,
  PromptInput,
  PromptInputTextarea,
  PromptInputToolbar,
  PromptInputSubmit,
  ToolConfirmation,
} from '@/components/ui/ai';
import { formatCurrency } from '@/lib/utils';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text?: string;
  data?: AiAssistResponse;
  appliedPatch?: boolean;
  addedSkus?: string[];
}

interface AiAssistantDrawerProps {
  isOpen: boolean;
  quoteId: string;
  board: Board | null;
  initialIntent?: AiAssistIntent;
  onClose: () => void;
  onOpenCatalogForSuggestion: (suggestion: AiMissingItemSuggestion) => void;
  onApplyPreselectionPatch: (patch: AiPreselectionPatch) => Promise<void>;
  onAddGroundedCatalogItem: (item: GroundedCatalogSuggestion) => Promise<void>;
}

export default function AiAssistantDrawer({
  isOpen,
  quoteId,
  board,
  onClose,
  onOpenCatalogForSuggestion,
  onApplyPreselectionPatch,
  onAddGroundedCatalogItem,
}: AiAssistantDrawerProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Paste a tender specification or SLD schedule to extract board preselection fields and matching catalogue items, or ask for missing-item checks and rule explanations. Every change requires your confirmation.',
    },
  ]);

  if (!isOpen) return null;

  const sendPrompt = async (promptText: string, intent: AiAssistIntent = 'general') => {
    if (!board || loading) return;
    const trimmed = promptText.trim();
    if (!trimmed) return;

    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: trimmed }]);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch('/api/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quoteId,
          boardId: board.id,
          prompt: trimmed,
          intent,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setMessages((prev) => [
          ...prev,
          { id: `e-${Date.now()}`, role: 'assistant', text: err.error || 'Assistant request failed.' },
        ]);
      } else {
        const data: AiAssistResponse = await res.json();
        setMessages((prev) => [
          ...prev,
          { id: `a-${Date.now()}`, role: 'assistant', data, addedSkus: [] },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'assistant', text: 'Network error contacting estimating assistant.' },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !board) return;
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: `Uploaded SLD file: ${file.name}` },
    ]);
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append('quoteId', quoteId);
      formData.append('boardId', board.id);
      formData.append('file', file);
      if (input.trim()) formData.append('notes', input.trim());

      const res = await fetch('/api/ai/extract-sld', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          { id: `e-${Date.now()}`, role: 'assistant', text: data.error || 'Could not process uploaded SLD.' },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            data: {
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
            },
            addedSkus: [],
          },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'assistant', text: `Upload failed for ${file.name}.` },
      ]);
    } finally {
      setLoading(false);
      if (fileRef.current) fileRef.current.value = '';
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
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-slate-900/30" onClick={onClose} />
      <aside
        aria-label="Estimating Assistant"
        className="relative w-[500px] max-w-[95vw] bg-white h-full border-l border-slate-200 shadow-2xl flex flex-col z-10 font-sans"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-slate-900" />
            <h3 className="text-sm font-semibold text-slate-900">Estimating Assistant</h3>
            <span className="text-[11px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full">
              {board?.name || 'No board'}
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close assistant"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <Conversation>
          {messages.map((m) => (
            <Message key={m.id} from={m.role}>
              {m.text && <p className="whitespace-pre-wrap">{m.text}</p>}

              {m.data && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      {m.data.mode === 'openai'
                        ? `OpenAI (${m.data.model})`
                        : 'Deterministic Q2C Analysis'}
                    </span>
                  </div>

                  <p className="font-medium text-slate-900">{m.data.summary}</p>

                  {m.data.preselectionPatch && (
                    <ToolConfirmation
                      title="Proposed Preselection Autofill"
                      description="Confirm to update this board's specification and re-sync automatic items."
                      confirmLabel={m.appliedPatch ? 'Applied' : 'Apply to Board Setup'}
                      busy={busyId === m.id}
                      onConfirm={() =>
                        !m.appliedPatch &&
                        handleConfirmPatch(m.id, m.data!.preselectionPatch!)
                      }
                    >
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {Object.entries(m.data.preselectionPatch).map(([k, v]) => (
                          <span
                            key={k}
                            className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-800 tabular-nums"
                          >
                            <strong>{k}:</strong> {String(v)}
                          </span>
                        ))}
                      </div>
                    </ToolConfirmation>
                  )}

                  {m.data.groundedCatalogSuggestions.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Matched Chadwick Catalogue Items
                      </div>
                      {m.data.groundedCatalogSuggestions.map((catItem) => {
                        const alreadyAdded = m.addedSkus?.includes(catItem.id);
                        return (
                          <div
                            key={catItem.id}
                            className="bg-white border border-slate-200 rounded-lg p-2.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate">
                                {catItem.description}
                              </div>
                              <div className="text-[11px] text-slate-600 tabular-nums">
                                {catItem.partNumber} · {formatCurrency(catItem.unitPrice)} ·{' '}
                                {catItem.labourHours}h
                              </div>
                            </div>
                            <button
                              disabled={alreadyAdded || busyId === `${m.id}-${catItem.id}`}
                              onClick={() => handleConfirmAddCatalog(m.id, catItem)}
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 shrink-0"
                            >
                              <Plus className="w-3 h-3" />
                              <span>{alreadyAdded ? 'Added' : 'Confirm Add'}</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {m.data.explanations.length > 0 && (
                    <div className="space-y-1.5">
                      {m.data.explanations.map((exp, idx) => (
                        <div key={idx} className="bg-white border border-slate-200 rounded-lg p-2.5">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            <span>{exp.title}</span>
                          </div>
                          <p className="text-xs text-slate-600 mt-1">{exp.detail}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {m.data.missingItems.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Missing-Item Checks
                      </div>
                      {m.data.missingItems.map((sug, idx) => (
                        <div
                          key={idx}
                          className="bg-white border border-amber-200 rounded-lg p-2.5 flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span>{sug.title}</span>
                            </div>
                            <p className="text-xs text-slate-600 mt-0.5">{sug.reason}</p>
                          </div>
                          <button
                            onClick={() => onOpenCatalogForSuggestion(sug)}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 shrink-0"
                          >
                            <Search className="w-3 h-3" />
                            <span>Browse</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {m.data.citations && m.data.citations.length > 0 && (
                    <div className="space-y-1 pt-1 border-t border-slate-200">
                      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                        Cited Sources
                      </div>
                      {m.data.citations.map((cit, idx) => (
                        <div key={idx} className="text-[11px] text-slate-600">
                          <strong className="text-slate-800">{cit.referenceCode}</strong> — {cit.title}
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500 pt-1.5 border-t border-slate-200">
                    {m.data.disclaimer}
                  </p>
                </div>
              )}
            </Message>
          ))}
        </Conversation>

        <div className="p-4 border-t border-slate-200 bg-white space-y-2.5">
          <Suggestions>
            <Suggestion
              disabled={loading || !board}
              suggestion="Check missing items"
              onClick={() =>
                sendPrompt(`Check ${board?.name} for missing items or unaddressed requirements`, 'missing_items')
              }
            />
            <Suggestion
              disabled={loading || !board}
              suggestion="Explain auto rules"
              onClick={() =>
                sendPrompt(`Explain the automatic items and pricing rules on ${board?.name}`, 'explain')
              }
            />
            <Suggestion
              disabled={loading || !board}
              suggestion="Extract Outdoor 800A spec"
              onClick={() =>
                sendPrompt(
                  'Outdoor Custom 800A 36kA IP56 Form 3b MSB with CT metering, SPD, and PM5340 power meter',
                  'extract_spec'
                )
              }
            />
          </Suggestions>

          <PromptInput
            onSubmit={(e) => {
              e.preventDefault();
              const isSpec = /\b(IP\d{2}|Form\s*\d|\d+kA|\d+A|outdoor|indoor|extract|SLD)\b/i.test(input);
              sendPrompt(input, isSpec ? 'extract_spec' : 'general');
            }}
          >
            <PromptInputTextarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  const isSpec = /\b(IP\d{2}|Form\s*\d|\d+kA|\d+A|outdoor|indoor|extract|SLD)\b/i.test(input);
                  sendPrompt(input, isSpec ? 'extract_spec' : 'general');
                }
              }}
              placeholder="Paste SLD/spec text to autofill setup, or ask about rules and missing items..."
            />
            <PromptInputToolbar>
              <div>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                  className="hidden"
                  onChange={handleFileUpload}
                />
                <button
                  type="button"
                  disabled={loading || !board}
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>Upload PDF or Image SLD</span>
                </button>
              </div>
              <PromptInputSubmit loading={loading} disabled={!input.trim() || !board} />
            </PromptInputToolbar>
          </PromptInput>
        </div>
      </aside>
    </div>
  );
}
