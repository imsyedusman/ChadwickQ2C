'use client';

import * as React from 'react';
import { Sparkles, User, Send, Loader2, Check, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export function Conversation({
  className,
  children,
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="log"
      aria-live="polite"
      className={cn('flex-1 overflow-y-auto px-5 py-4 space-y-4', className)}
    >
      {children}
    </div>
  );
}

export function Message({
  from,
  className,
  children,
}: {
  from: 'user' | 'assistant';
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex items-start gap-2.5',
        from === 'user' ? 'flex-row-reverse' : 'flex-row',
        className
      )}
    >
      <div
        className={cn(
          'w-7 h-7 rounded-full flex items-center justify-center shrink-0 border',
          from === 'user'
            ? 'bg-slate-900 text-white border-slate-900'
            : 'bg-slate-100 text-slate-800 border-slate-200'
        )}
      >
        {from === 'user' ? <User className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
      </div>
      <div
        className={cn(
          'rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed max-w-[88%]',
          from === 'user'
            ? 'bg-slate-900 text-white'
            : 'bg-slate-100 text-slate-900 border border-slate-200/80'
        )}
      >
        {children}
      </div>
    </div>
  );
}

export function Suggestions({
  className,
  children,
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-wrap gap-1.5', className)}>{children}</div>;
}

export function Suggestion({
  suggestion,
  onClick,
  disabled,
  className,
}: {
  suggestion: string;
  onClick: (suggestion: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={disabled}
      onClick={() => onClick(suggestion)}
      className={cn(
        'h-7 px-2.5 text-xs font-medium rounded-full border-slate-200 text-slate-700 hover:bg-slate-100 hover:text-slate-900',
        className
      )}
    >
      {suggestion}
    </Button>
  );
}

export function PromptInput({
  onSubmit,
  className,
  children,
}: {
  onSubmit: (e: React.FormEvent) => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <form
      onSubmit={onSubmit}
      className={cn(
        'rounded-xl border border-slate-300 bg-white p-2 focus-within:border-slate-900 transition-colors',
        className
      )}
    >
      {children}
    </form>
  );
}

export function PromptInputTextarea({
  className,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      rows={2}
      className={cn(
        'w-full resize-none bg-transparent px-1.5 py-1 text-xs text-slate-900 placeholder:text-slate-500 focus:outline-none',
        className
      )}
      {...props}
    />
  );
}

export function PromptInputToolbar({
  className,
  children,
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('flex items-center justify-between gap-2 pt-1.5', className)}>
      {children}
    </div>
  );
}

export function PromptInputSubmit({
  loading,
  disabled,
}: {
  loading?: boolean;
  disabled?: boolean;
}) {
  return (
    <Button
      type="submit"
      size="sm"
      disabled={disabled || loading}
      className="h-7 px-3 rounded-md bg-slate-900 text-white hover:bg-slate-800 text-xs font-medium"
    >
      {loading ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Send className="w-3 h-3 mr-1" />}
      Send
    </Button>
  );
}

export function ToolConfirmation({
  title,
  description,
  confirmLabel,
  onConfirm,
  onDismiss,
  busy,
  children,
}: {
  title: string;
  description?: string;
  confirmLabel: string;
  onConfirm: () => void;
  onDismiss?: () => void;
  busy?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-slate-300 bg-white p-3 space-y-2.5">
      <div>
        <div className="text-xs font-semibold text-slate-900">{title}</div>
        {description && <p className="text-xs text-slate-600 mt-0.5">{description}</p>}
      </div>
      {children}
      <div className="flex items-center justify-end gap-2 pt-1">
        {onDismiss && (
          <Button type="button" variant="ghost" size="sm" onClick={onDismiss} className="h-7 px-2.5 text-xs">
            <X className="w-3 h-3 mr-1" />
            Dismiss
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          disabled={busy}
          onClick={onConfirm}
          className="h-7 px-3 text-xs bg-slate-900 text-white hover:bg-slate-800"
        >
          {busy ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Check className="w-3 h-3 mr-1" />}
          {confirmLabel}
        </Button>
      </div>
    </div>
  );
}
