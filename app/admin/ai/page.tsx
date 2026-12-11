'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Activity,
  Shield,
  Sliders,
  BookOpen,
  Plus,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';

interface AiConfig {
  enabled: boolean;
  model: string;
  routineModel: string;
  reasoningModel: string;
  enableExplanations: boolean;
  enableMissingItems: boolean;
  enableSldExtraction: boolean;
  enablePreselectionAutofill: boolean;
  dailyRequestLimitPerUser: number;
  dailyTokenLimitPerUser: number;
  maxHistoryTurns: number;
  requestTimeoutMs: number;
}

interface AiUsage {
  totalRequests: number;
  openaiRequests: number;
  fallbackRequests: number;
  totalTokens: number;
  totalEstimatedCostUsd: number;
  avgLatencyMs: number;
  recent: Array<{
    id: string;
    intent: string;
    model: string;
    mode: string;
    inputTokens: number;
    outputTokens: number;
    tokens: number;
    estimatedCostUsd: number;
    latencyMs: number;
    status: string;
    createdAt: string;
  }>;
}

export default function AdminAiSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [hasApiKey, setHasApiKey] = useState(false);
  const [allowedModels, setAllowedModels] = useState<string[]>([
    'gpt-6-luna',
    'gpt-6.2-sol',
    'gpt-5.4-mini',
    'gpt-5.4',
    'gpt-4.1-mini',
    'gpt-4.1',
    'gpt-4o-mini',
    'gpt-4o',
  ]);
  const [config, setConfig] = useState<AiConfig>({
    enabled: true,
    model: 'gpt-6-luna',
    routineModel: 'gpt-6-luna',
    reasoningModel: 'gpt-6.2-sol',
    enableExplanations: true,
    enableMissingItems: true,
    enableSldExtraction: true,
    enablePreselectionAutofill: true,
    dailyRequestLimitPerUser: 60,
    dailyTokenLimitPerUser: 150000,
    maxHistoryTurns: 8,
    requestTimeoutMs: 30000,
  });
  const [usage, setUsage] = useState<AiUsage>({
    totalRequests: 0,
    openaiRequests: 0,
    fallbackRequests: 0,
    totalTokens: 0,
    totalEstimatedCostUsd: 0,
    avgLatencyMs: 0,
    recent: [],
  });
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [kbEntries, setKbEntries] = useState<
    Array<{ id: string; title: string; category: string; referenceCode: string; summary: string }>
  >([]);
  const [newKb, setNewKb] = useState({
    title: '',
    referenceCode: '',
    category: 'chadwick_rule',
    summary: '',
  });
  const [addingKb, setAddingKb] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [aiRes, kbRes] = await Promise.all([
        fetch('/api/admin/ai'),
        fetch('/api/admin/ai/knowledge'),
      ]);
      if (aiRes.ok) {
        const data = await aiRes.json();
        setConfig(data.config);
        setUsage(data.usage);
        setHasApiKey(Boolean(data.hasApiKey));
        if (Array.isArray(data.allowedModels)) setAllowedModels(data.allowedModels);
      } else {
        toast.error('Failed to load AI settings');
      }
      if (kbRes.ok) {
        const kbData = await kbRes.json();
        setKbEntries(kbData.entries || []);
      }
    } catch {
      toast.error('Network error loading AI settings');
    } finally {
      setLoading(false);
    }
  };

  const handleAddKb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKb.title.trim() || !newKb.referenceCode.trim() || !newKb.summary.trim()) {
      toast.error('Enter title, reference code and summary');
      return;
    }
    setAddingKb(true);
    try {
      const res = await fetch('/api/admin/ai/knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newKb),
      });
      if (!res.ok) {
        toast.error('Failed to save knowledge entry');
        return;
      }
      const data = await res.json();
      setKbEntries((prev) => [data.entry, ...prev]);
      setNewKb({ title: '', referenceCode: '', category: 'chadwick_rule', summary: '' });
      toast.success('Added knowledge base reference');
    } finally {
      setAddingKb(false);
    }
  };

  const handleDeleteKb = async (id: string) => {
    const res = await fetch(`/api/admin/ai/knowledge?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setKbEntries((prev) => prev.filter((k) => k.id !== id));
      toast.success('Removed knowledge entry');
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSave = async (next: AiConfig) => {
    setConfig(next);
    setSaving(true);
    try {
      const res = await fetch('/api/admin/ai', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      if (!res.ok) {
        toast.error('Failed to save AI configuration');
        return;
      }
      toast.success('AI settings saved');
    } catch {
      toast.error('Error saving AI settings');
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/admin/ai/test', { method: 'POST' });
      const data = await res.json();
      setTestResult({ ok: Boolean(data.ok), message: data.message || 'Test finished' });
    } catch {
      setTestResult({ ok: false, message: 'Request failed while testing OpenAI connection.' });
    } finally {
      setTesting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto p-8 flex items-center justify-center min-h-[50vh]">
        <Loader2 className="w-6 h-6 animate-spin text-slate-600" />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6 font-sans">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Admin Dashboard</span>
          </Link>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-slate-800" />
            <span>AI Assistant &amp; OpenAI Settings</span>
          </h1>
          <p className="text-sm text-slate-600">
            Configure OpenAI model, feature controls, and server-side connectivity. API credentials are read strictly from server environment variables.
          </p>
        </div>
        <Button onClick={handleTestConnection} disabled={testing} variant="outline">
          {testing ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Activity className="w-4 h-4 mr-2" />}
          Test Connection
        </Button>
      </div>

      {/* Credential Status */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Shield className="w-5 h-5 text-slate-700 mt-0.5 shrink-0" />
          <div>
            <div className="text-sm font-semibold text-slate-900">Server Environment Credential</div>
            <p className="text-xs text-slate-600 mt-0.5">
              <code>OPENAI_API_KEY</code> is never stored in the database or exposed to browser bundles.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {hasApiKey ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Configured via environment
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
              <AlertCircle className="w-3.5 h-3.5" />
              Not set (Deterministic fallback active)
            </span>
          )}
        </div>
      </section>

      {testResult && (
        <div
          className={`p-4 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            testResult.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          {testResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{testResult.message}</span>
        </div>
      )}

      {/* Model & Feature Controls */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-slate-700" />
            <h2 className="text-base font-semibold text-slate-900">Model &amp; Feature Controls</h2>
          </div>
          {saving && <span className="text-xs text-slate-500">Saving...</span>}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700">Routine Model (Default: gpt-6-luna)</label>
            <select
              value={config.routineModel}
              onChange={(e) => handleSave({ ...config, routineModel: e.target.value, model: e.target.value })}
              className="w-full h-9 px-3 rounded-md border border-slate-300 bg-white text-sm text-slate-900"
            >
              {allowedModels.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500">
              Used via OpenAI Responses API for routine questions and rule explanations.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700">Complex Reasoning Model (Default: gpt-6.2-sol)</label>
            <select
              value={config.reasoningModel}
              onChange={(e) => handleSave({ ...config, reasoningModel: e.target.value })}
              className="w-full h-9 px-3 rounded-md border border-slate-300 bg-white text-sm text-slate-900"
            >
              {allowedModels.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500">
              Used for missing-item analysis, SLD/spec extraction, and complex multi-step queries.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-1">
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-600">Daily Requests / User</label>
            <input
              type="number"
              min={1}
              max={1000}
              value={config.dailyRequestLimitPerUser}
              onChange={(e) =>
                setConfig({ ...config, dailyRequestLimitPerUser: Number(e.target.value) || 60 })
              }
              onBlur={() => handleSave(config)}
              className="w-full h-9 px-3 rounded-md border border-slate-300 bg-white text-sm tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-600">Daily Tokens / User</label>
            <input
              type="number"
              min={1000}
              max={5000000}
              step={5000}
              value={config.dailyTokenLimitPerUser}
              onChange={(e) =>
                setConfig({ ...config, dailyTokenLimitPerUser: Number(e.target.value) || 150000 })
              }
              onBlur={() => handleSave(config)}
              className="w-full h-9 px-3 rounded-md border border-slate-300 bg-white text-sm tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-600">Max History Turns</label>
            <input
              type="number"
              min={2}
              max={24}
              value={config.maxHistoryTurns}
              onChange={(e) =>
                setConfig({ ...config, maxHistoryTurns: Number(e.target.value) || 8 })
              }
              onBlur={() => handleSave(config)}
              className="w-full h-9 px-3 rounded-md border border-slate-300 bg-white text-sm tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-600">Request Timeout (ms)</label>
            <input
              type="number"
              min={5000}
              max={120000}
              step={1000}
              value={config.requestTimeoutMs}
              onChange={(e) =>
                setConfig({ ...config, requestTimeoutMs: Number(e.target.value) || 30000 })
              }
              onBlur={() => handleSave(config)}
              className="w-full h-9 px-3 rounded-md border border-slate-300 bg-white text-sm tabular-nums"
            />
          </div>
        </div>

        <div className="flex items-center justify-between p-4 rounded-lg border border-slate-200 bg-slate-50">
          <div>
            <div className="text-sm font-semibold text-slate-900">Enable AI Assistant</div>
            <div className="text-xs text-slate-600">Master switch for OpenAI Responses API calls across New Workspace</div>
          </div>
          <Switch
            checked={config.enabled}
            onCheckedChange={(checked) => handleSave({ ...config, enabled: checked })}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          {[
            {
              key: 'enableExplanations' as const,
              title: 'Contextual Engineering Explanations',
              desc: 'Plain-English explanations grounded in Q2C rules and board items.',
            },
            {
              key: 'enableMissingItems' as const,
              title: 'Missing-Item Review Suggestions',
              desc: 'Advisory suggestions requiring explicit estimator confirmation.',
            },
            {
              key: 'enableSldExtraction' as const,
              title: 'SLD & Specification Extraction',
              desc: 'Parse pasted tender specs or SLD schedules against real catalogue items.',
            },
            {
              key: 'enablePreselectionAutofill' as const,
              title: 'Preselection Autofill Proposals',
              desc: 'Propose board setup fields for user review before applying.',
            },
          ].map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between p-3.5 rounded-lg border border-slate-200"
            >
              <div className="pr-3">
                <div className="text-xs font-semibold text-slate-900">{item.title}</div>
                <div className="text-xs text-slate-500 mt-0.5">{item.desc}</div>
              </div>
              <Switch
                checked={config[item.key]}
                disabled={!config.enabled}
                onCheckedChange={(checked) => handleSave({ ...config, [item.key]: checked })}
              />
            </div>
          ))}
        </div>
      </section>

      {/* Engineering Knowledge Base */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <BookOpen className="w-4 h-4 text-slate-700" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">Engineering Knowledge Base</h2>
            <p className="text-xs text-slate-500">
              Licensed Australian standards, manufacturer documentation and approved Chadwick rules cited in AI findings. AI never verifies compliance.
            </p>
          </div>
        </div>

        <form onSubmit={handleAddKb} className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-lg border border-slate-200">
          <input
            type="text"
            placeholder="Title (e.g. AS/NZS 3000 Wiring Rules)"
            value={newKb.title}
            onChange={(e) => setNewKb({ ...newKb, title: e.target.value })}
            className="h-9 px-3 rounded-md border border-slate-300 bg-white text-xs"
          />
          <input
            type="text"
            placeholder="Reference code (e.g. AS/NZS 3000)"
            value={newKb.referenceCode}
            onChange={(e) => setNewKb({ ...newKb, referenceCode: e.target.value })}
            className="h-9 px-3 rounded-md border border-slate-300 bg-white text-xs"
          />
          <select
            value={newKb.category}
            onChange={(e) => setNewKb({ ...newKb, category: e.target.value })}
            className="h-9 px-3 rounded-md border border-slate-300 bg-white text-xs"
          >
            <option value="australian_standard">Licensed Australian Standard</option>
            <option value="manufacturer_doc">Manufacturer Documentation</option>
            <option value="chadwick_rule">Approved Chadwick Rule</option>
          </select>
          <input
            type="text"
            placeholder="Approved guidance summary cited by AI..."
            value={newKb.summary}
            onChange={(e) => setNewKb({ ...newKb, summary: e.target.value })}
            className="md:col-span-2 h-9 px-3 rounded-md border border-slate-300 bg-white text-xs"
          />
          <Button type="submit" disabled={addingKb} size="sm" className="h-9 bg-slate-900 text-white hover:bg-slate-800">
            <Plus className="w-3.5 h-3.5 mr-1" />
            Add Reference
          </Button>
        </form>

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
          {kbEntries.map((kb) => (
            <div key={kb.id} className="p-3.5 flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-900">
                  {kb.referenceCode} — {kb.title}
                </div>
                <p className="text-xs text-slate-600 mt-0.5">{kb.summary}</p>
              </div>
              <button
                onClick={() => handleDeleteKb(kb.id)}
                className="p-1.5 rounded text-slate-400 hover:text-red-700 hover:bg-red-50"
                aria-label={`Remove ${kb.title}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Usage Tracking */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Usage Tracking</h2>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4 tabular-nums">
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-500">Total Requests</div>
            <div className="text-xl font-bold text-slate-900 mt-1">{usage.totalRequests}</div>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-500">OpenAI Calls</div>
            <div className="text-xl font-bold text-slate-900 mt-1">{usage.openaiRequests}</div>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-500">Total Tokens</div>
            <div className="text-xl font-bold text-slate-900 mt-1">
              {usage.totalTokens.toLocaleString('en-AU')}
            </div>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-500">Est. Cost (USD)</div>
            <div className="text-xl font-bold text-slate-900 mt-1">
              ${(usage.totalEstimatedCostUsd || 0).toFixed(4)}
            </div>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-500">Avg Latency</div>
            <div className="text-xl font-bold text-slate-900 mt-1">
              {usage.avgLatencyMs ? `${usage.avgLatencyMs}ms` : '—'}
            </div>
          </div>
        </div>

        {usage.recent.length > 0 && (
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 px-3">Intent</th>
                  <th className="py-2 px-3">Model</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">Tokens (In/Out)</th>
                  <th className="py-2 px-3 text-right">Est. Cost</th>
                  <th className="py-2 px-3 text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {usage.recent.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 px-3 font-medium text-slate-900">{r.intent}</td>
                    <td className="py-2 px-3 text-slate-600">{r.model}</td>
                    <td className="py-2 px-3 text-slate-600 capitalize">{r.status || r.mode}</td>
                    <td className="py-2 px-3 text-right text-slate-700">
                      {r.tokens} ({r.inputTokens || 0}/{r.outputTokens || 0})
                    </td>
                    <td className="py-2 px-3 text-right text-slate-700">
                      ${(r.estimatedCostUsd || 0).toFixed(4)}
                    </td>
                    <td className="py-2 px-3 text-right text-slate-600">
                      {r.latencyMs ? `${r.latencyMs}ms` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
