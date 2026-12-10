'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Percent, Plus, Pencil, Trash2, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { useQuote, type Item } from '@/context/QuoteContext';
import { formatCurrency } from '@/lib/utils';

export default function CommercialPriceAdjustments() {
  const {
    boards,
    selectedBoardId,
    addItemToBoard,
    updateItem,
    removeItem,
  } = useQuote();

  const [isOpen, setIsOpen] = useState(true);
  const [targetBoardId, setTargetBoardId] = useState<string>('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDesc, setEditDesc] = useState('');
  const [editAmount, setEditAmount] = useState('');

  const resolvedBoardId = useMemo(() => {
    if (targetBoardId && boards.some((b) => b.id === targetBoardId)) {
      return targetBoardId;
    }
    if (selectedBoardId && boards.some((b) => b.id === selectedBoardId)) {
      return selectedBoardId;
    }
    return boards[0]?.id || '';
  }, [targetBoardId, selectedBoardId, boards]);

  const activeBoard = useMemo(
    () => boards.find((b) => b.id === resolvedBoardId) || null,
    [boards, resolvedBoardId]
  );

  const adjustments = useMemo(() => {
    if (!activeBoard) return [];
    return (activeBoard.items || []).filter((i) => i.subcategory === 'Price Adjustment');
  }, [activeBoard]);

  const allQuoteAdjustmentTotal = useMemo(() => {
    return boards.reduce((sum, b) => {
      const boardAdj = (b.items || [])
        .filter((i) => i.subcategory === 'Price Adjustment')
        .reduce((s, i) => s + (Number(i.unitPrice) || 0) * (Number(i.quantity) || 0), 0);
      return sum + boardAdj;
    }, 0);
  }, [boards]);

  const boardAdjustmentTotal = useMemo(() => {
    return adjustments.reduce(
      (sum, item) => sum + (Number(item.unitPrice) || 0) * (Number(item.quantity) || 0),
      0
    );
  }, [adjustments]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBoard) return;

    const trimmed = description.trim();
    const parsedAmount = parseFloat(amount);
    if (!trimmed) {
      toast.error('Enter a description for the price adjustment.');
      return;
    }
    if (Number.isNaN(parsedAmount) || parsedAmount === 0) {
      toast.error('Enter a non-zero adjustment amount.');
      return;
    }

    setSubmitting(true);
    try {
      await addItemToBoard(activeBoard.id, {
        category: 'Other',
        subcategory: 'Price Adjustment',
        name: trimmed,
        description: trimmed,
        unitPrice: parsedAmount,
        labourHours: 0,
        quantity: 1,
        partNumber: null,
      });
      setDescription('');
      setAmount('');
      setShowAddForm(false);
      toast.success(`Added price adjustment to ${activeBoard.name}`);
    } catch (err: any) {
      toast.error(err?.message || 'Could not add price adjustment');
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (item: Item) => {
    setEditingId(item.id);
    setEditDesc(item.description || item.name);
    setEditAmount(String((Number(item.unitPrice) || 0) * (Number(item.quantity) || 1)));
  };

  const handleSaveEdit = async (item: Item) => {
    const trimmed = editDesc.trim();
    const parsedAmount = parseFloat(editAmount);
    if (!trimmed || Number.isNaN(parsedAmount)) {
      toast.error('Enter a valid description and amount.');
      return;
    }
    setSubmitting(true);
    try {
      await updateItem(item.id, {
        name: trimmed,
        description: trimmed,
        unitPrice: parsedAmount,
        quantity: 1,
        labourHours: 0,
      });
      setEditingId(null);
      toast.success('Price adjustment updated');
    } catch {
      toast.error('Could not update price adjustment');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (item: Item) => {
    setSubmitting(true);
    try {
      await removeItem(item.id);
      toast.success('Price adjustment removed');
    } catch {
      toast.error('Could not remove price adjustment');
    } finally {
      setSubmitting(false);
    }
  };

  if (boards.length === 0) return null;

  return (
    <div className="border-b border-slate-200 bg-white font-sans">
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className="w-full flex items-center justify-between p-4 hover:bg-slate-50 transition-colors"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Percent className="w-4 h-4 text-slate-500" />
          <span>Price Adjustments</span>
          {allQuoteAdjustmentTotal !== 0 && (
            <span
              className={`text-xs font-medium px-1.5 py-0.5 rounded tabular-nums ${
                allQuoteAdjustmentTotal < 0
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-800'
              }`}
            >
              {allQuoteAdjustmentTotal > 0 ? '+' : ''}
              {formatCurrency(allQuoteAdjustmentTotal)}
            </span>
          )}
        </div>
        {isOpen ? (
          <ChevronDown className="w-4 h-4 text-slate-400" />
        ) : (
          <ChevronRight className="w-4 h-4 text-slate-400" />
        )}
      </button>

      {isOpen && (
        <div className="px-4 pb-4 space-y-3 text-xs">
          <p className="text-slate-500 leading-relaxed">
            Direct discounts (negative) or surcharges (positive) applied to the board sell price ex GST without affecting material, labour or margin.
          </p>

          {boards.length > 1 && (
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="commercial-adj-board" className="font-medium text-slate-600">
                Board
              </label>
              <select
                id="commercial-adj-board"
                value={resolvedBoardId}
                onChange={(e) => {
                  setTargetBoardId(e.target.value);
                  setEditingId(null);
                }}
                className="h-8 px-2.5 rounded-md border border-slate-300 bg-white text-xs text-slate-900"
              >
                {boards.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {adjustments.length > 0 ? (
            <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
              {adjustments.map((item) => {
                const lineTotal = (Number(item.unitPrice) || 0) * (Number(item.quantity) || 0);
                const isEditing = editingId === item.id;

                if (isEditing) {
                  return (
                    <div key={item.id} className="p-2.5 bg-blue-50/40 space-y-2">
                      <input
                        type="text"
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        placeholder="Adjustment description"
                        className="w-full h-8 px-2.5 rounded border border-slate-300 bg-white text-xs text-slate-900"
                      />
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400">
                            $
                          </span>
                          <input
                            type="number"
                            step="0.01"
                            value={editAmount}
                            onChange={(e) => setEditAmount(e.target.value)}
                            className="w-full h-8 pl-6 pr-2.5 rounded border border-slate-300 bg-white text-xs text-slate-900 tabular-nums"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleSaveEdit(item)}
                          className="h-8 px-2.5 rounded bg-blue-600 text-white font-medium hover:bg-blue-700 inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => setEditingId(null)}
                          className="h-8 w-8 rounded border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 inline-flex items-center justify-center"
                          aria-label="Cancel edit"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={item.id}
                    className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-slate-900 truncate">
                        {item.description || item.name}
                      </div>
                      {Number(item.quantity) !== 1 && (
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {Number(item.quantity)} × {formatCurrency(Number(item.unitPrice) || 0)}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`font-semibold tabular-nums ${
                          lineTotal < 0 ? 'text-emerald-700' : 'text-slate-900'
                        }`}
                      >
                        {lineTotal > 0 ? '+' : ''}
                        {formatCurrency(lineTotal)}
                      </span>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => startEdit(item)}
                        className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                        title="Edit adjustment"
                        aria-label="Edit adjustment"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleDelete(item)}
                        className="p-1 rounded text-slate-400 hover:text-red-700 hover:bg-red-50"
                        title="Remove adjustment"
                        aria-label="Remove adjustment"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              <div className="px-3 py-2 bg-slate-50 flex items-center justify-between font-semibold text-slate-700 tabular-nums">
                <span>Board adjustment subtotal</span>
                <span>
                  {boardAdjustmentTotal > 0 ? '+' : ''}
                  {formatCurrency(boardAdjustmentTotal)}
                </span>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-200 px-3 py-3 text-center text-slate-500">
              No price adjustments on {activeBoard?.name || 'this board'}.
            </div>
          )}

          {showAddForm ? (
            <form onSubmit={handleAdd} className="rounded-lg border border-blue-200 bg-blue-50/30 p-3 space-y-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-600">Description</label>
                <input
                  type="text"
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Commercial discount, Rush fabrication"
                  className="w-full h-8 px-2.5 rounded-md border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                  autoFocus
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-600">
                  Amount ex GST (use negative for discount)
                </label>
                <div className="relative">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400">$</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="-500.00"
                    className="w-full h-8 pl-6 pr-2.5 rounded-md border border-slate-300 bg-white text-xs text-slate-900 tabular-nums focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setShowAddForm(false);
                    setDescription('');
                    setAmount('');
                  }}
                  className="h-8 px-2.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-8 px-3 rounded-md bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50"
                >
                  {submitting ? 'Adding...' : 'Add adjustment'}
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setShowAddForm(true)}
              className="w-full h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add price adjustment</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
