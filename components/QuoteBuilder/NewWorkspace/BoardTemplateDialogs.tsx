'use client';

import React, { useState, useEffect } from 'react';
import { BookmarkPlus, Layers, Loader2, Trash2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import type { Board } from '@/context/QuoteContext';

export interface BoardTemplateSummary {
  id: string;
  name: string;
  description?: string | null;
  boardType?: string | null;
  enclosureType?: string | null;
  itemCount: number;
  createdBy?: string | null;
  createdAt: string;
}

interface SaveBoardTemplateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  board: Board;
}

export function SaveBoardTemplateDialog({
  open,
  onOpenChange,
  board,
}: SaveBoardTemplateDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName(`${board.name} Template`);
      setDescription('');
    }
  }, [open, board.name]);

  const handleSave = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const res = await fetch('/api/board-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          boardId: board.id,
          name: name.trim(),
          description: description.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not save board template');
      }
      toast.success(`Saved board template "${data.template?.name || name.trim()}"`);
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save board template');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="q2c-estimating sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <BookmarkPlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>Save board as reusable template</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Saves <strong>{board.name}</strong> configuration and {(board.items || []).length} items as a
            reusable starting point for future quotations.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div>
            <label htmlFor="tpl-name" className="block text-[11px] font-medium text-foreground/85 mb-1">
              Template name
            </label>
            <input
              id="tpl-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Standard 800A Custom MSB"
              className="w-full h-8 px-2.5 rounded-lg border border-input text-xs text-foreground focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label htmlFor="tpl-desc" className="block text-[11px] font-medium text-foreground/85 mb-1">
              Notes (optional)
            </label>
            <input
              id="tpl-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. 2-tier indoor custom, CT metering, 36kA"
              className="w-full h-8 px-2.5 rounded-lg border border-input text-xs text-foreground focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <DialogFooter>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-8 px-3 rounded-lg border border-input bg-card text-xs font-medium text-foreground/85 hover:bg-muted/60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || !name.trim()}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-primary hover:bg-[var(--brand-action-hover)] disabled:opacity-50 text-xs font-medium text-primary-foreground"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Save template</span>
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface AddFromTemplateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  quoteId: string;
  onCreated: (newBoardId: string) => Promise<void>;
}

export function AddFromTemplateDialog({
  open,
  onOpenChange,
  quoteId,
  onCreated,
}: AddFromTemplateDialogProps) {
  const [templates, setTemplates] = useState<BoardTemplateSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string>('');
  const [boardName, setBoardName] = useState('');
  const [creating, setCreating] = useState(false);

  const loadTemplates = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/board-templates', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.templates)) {
        setTemplates(data.templates);
        if (data.templates.length > 0 && !selectedId) {
          setSelectedId(data.templates[0].id);
          setBoardName(data.templates[0].name.replace(/\s*Template$/i, ''));
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      loadTemplates();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleSelect = (tpl: BoardTemplateSummary) => {
    setSelectedId(tpl.id);
    setBoardName(tpl.name.replace(/\s*Template$/i, ''));
  };

  const handleDelete = async (e: React.MouseEvent, tpl: BoardTemplateSummary) => {
    e.stopPropagation();
    try {
      const res = await fetch(`/api/board-templates/${tpl.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Could not delete template');
      }
      setTemplates((prev) => prev.filter((t) => t.id !== tpl.id));
      if (selectedId === tpl.id) setSelectedId('');
      toast.success(`Deleted template "${tpl.name}"`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete template');
    }
  };

  const handleCreate = async () => {
    if (!selectedId) return;
    setCreating(true);
    try {
      const res = await fetch(`/api/quotes/${quoteId}/boards/from-template`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          templateId: selectedId,
          name: boardName.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.board?.id) {
        throw new Error(data.error || 'Failed to create board from template');
      }
      await onCreated(data.board.id);
      toast.success(`Created board "${data.board.name}" from template`);
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create board from template');
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="q2c-estimating sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>New board from template</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Create a new board using a saved board configuration and component list.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
            <span>Loading templates…</span>
          </div>
        ) : templates.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted-foreground border border-dashed border-border rounded-lg">
            No saved board templates yet. Open any board&apos;s actions menu and choose{' '}
            <strong>Save as template</strong>.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="max-h-56 overflow-y-auto border border-border rounded-lg divide-y divide-border">
              {templates.map((tpl) => {
                const active = tpl.id === selectedId;
                return (
                  <div
                    key={tpl.id}
                    onClick={() => handleSelect(tpl)}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 cursor-pointer text-xs transition-colors ${
                      active ? 'bg-blue-50/70 dark:bg-blue-950/40' : 'hover:bg-muted/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-foreground truncate">{tpl.name}</div>
                      <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 mt-0.5">
                        {tpl.enclosureType && (
                          <span className="px-1.5 py-0.25 rounded bg-muted text-foreground/85 font-medium">
                            {tpl.enclosureType}
                          </span>
                        )}
                        {tpl.boardType && <span>{tpl.boardType}</span>}
                        <span>· {tpl.itemCount} items</span>
                      </div>
                      {tpl.description && (
                        <div className="text-[11px] text-muted-foreground truncate mt-0.5">
                          {tpl.description}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleDelete(e, tpl)}
                      title="Delete template"
                      className="p-1.5 rounded-md text-muted-foreground hover:text-red-600 dark:text-red-300 hover:bg-red-50 dark:bg-red-950/40 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div>
              <label htmlFor="new-board-tpl-name" className="block text-[11px] font-medium text-foreground/85 mb-1">
                New board name
              </label>
              <input
                id="new-board-tpl-name"
                type="text"
                value={boardName}
                onChange={(e) => setBoardName(e.target.value)}
                placeholder="e.g. MSB-2"
                className="w-full h-8 px-2.5 rounded-lg border border-input text-xs text-foreground focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        )}

        <DialogFooter>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-8 px-3 rounded-lg border border-input bg-card text-xs font-medium text-foreground/85 hover:bg-muted/60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={creating || !selectedId}
            onClick={handleCreate}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-primary hover:bg-[var(--brand-action-hover)] disabled:opacity-50 text-xs font-medium text-primary-foreground"
          >
            {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Create board</span>
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
