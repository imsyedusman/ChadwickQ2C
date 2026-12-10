'use client';

import React, { useState } from 'react';
import { Sparkles, X, Send, Loader2, CheckCircle2, AlertTriangle, Search } from 'lucide-react';
import type { Board } from '@/context/QuoteContext';
import type { AiAssistResponse, AiAssistIntent, AiMissingItemSuggestion } from '@/lib/ai-assistant';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text?: string;
  data?: AiAssistResponse;
}

interface AiAssistantDrawerProps {
  isOpen: boolean;
  quoteId: string;
  board: Board | null;
  onClose: () => void;
  onOpenCatalogForSuggestion: (suggestion: AiMissingItemSuggestion) => void;
}

export default function AiAssistantDrawer({
  isOpen,
  quoteId,
  board,
  onClose,
  onOpenCatalogForSuggestion,
}: AiAssistantDrawerProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ask for plain-English explanations of board rules, auto-added dependencies, or a missing-item check. Suggestions always require your confirmation before anything is added.',
    },
  ]);

  if (!isOpen) return null;

  const sendPrompt = async (promptText: string, intent: AiAssistIntent = 'general') => {
    if (!board || loading) return;
    const trimmed = promptText.trim();
    if (!trimmed) return;

    const userTurn: ChatTurn = { id: `u-${Date.now()}`, role: 'user', text: trimmed };
    setMessages((prev) => [...prev, userTurn]);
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
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            text: err.error || 'Unable to reach assistant right now. Please try again.',
          },
        ]);
      } else {
        const data: AiAssistResponse = await res.json();
        setMessages((prev) => [
          ...prev,
          { id: `a-${Date.now()}`, role: 'assistant', data },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: 'Network error while contacting the estimating assistant.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-slate-900/30" onClick={onClose} />
      <aside
        aria-label="Estimating Assistant"
        className="relative w-[480px] max-w-[95vw] bg-white h-full border-l border-slate-200 shadow-2xl flex flex-col z-10"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-slate-900" />
            <h3 className="text-sm font-semibold text-slate-900">Estimating Assistant</h3>
            <span className="text-[11px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full">
              {board?.name || 'Board'}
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

        {/* Message Stream */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                m.role === 'user'
                  ? 'bg-slate-900 text-white ml-10'
                  : 'bg-slate-100 text-slate-800 mr-4'
              }`}
            >
              {m.text && <p>{m.text}</p>}

              {m.data && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-600">
                      {m.data.mode === 'openai' ? 'OpenAI Assisted' : 'Deterministic Q2C Analysis'}
                    </span>
                  </div>

                  <p className="font-medium text-slate-900">{m.data.summary}</p>

                  {m.data.explanations.length > 0 && (
                    <div className="space-y-2 pt-1">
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
                    <div className="space-y-2 pt-1">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Suggested Checks (Confirmation Required)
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
                            <p className="text-xs text-slate-600 mt-1">{sug.reason}</p>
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

                  <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-200">
                    {m.data.disclaimer}
                  </p>
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-slate-500 px-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Analysing board configuration and items...</span>
            </div>
          )}
        </div>

        {/* Prompt Chips + Composer */}
        <div className="p-4 border-t border-slate-200 bg-white space-y-2.5">
          <div className="flex flex-wrap gap-1.5">
            <button
              disabled={loading || !board}
              onClick={() => sendPrompt(`Check ${board?.name} for missing items or unaddressed requirements`, 'missing_items')}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              Check missing items
            </button>
            <button
              disabled={loading || !board}
              onClick={() => sendPrompt(`Explain the automatic items and pricing rules on ${board?.name}`, 'explain')}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              Explain auto rules
            </button>
            <button
              disabled={loading || !board}
              onClick={() => sendPrompt(`Summarise ${board?.name} for engineering review`, 'general')}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              Review summary
            </button>
          </div>

          <div className="border border-slate-300 rounded-xl p-2 bg-white focus-within:border-slate-900">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendPrompt(input, 'general');
                }
              }}
              placeholder="Ask about pricing rules, auto-paired accessories, or missing items..."
              className="w-full text-xs text-slate-900 placeholder:text-slate-500 resize-none focus:outline-none bg-transparent"
            />
            <div className="flex justify-end mt-1.5">
              <button
                disabled={loading || !input.trim() || !board}
                onClick={() => sendPrompt(input, 'general')}
                className="inline-flex items-center gap-1.5 h-7 px-3 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-40"
              >
                <Send className="w-3 h-3" />
                <span>Send</span>
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
