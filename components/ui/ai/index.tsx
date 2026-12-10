'use client';

import * as React from 'react';
import {
  Sparkles,
  User,
  ArrowUp,
  Square,
  Loader2,
  Check,
  X,
  ChevronDown,
  BookOpen,
  Wrench,
  Paperclip,
  AlertCircle,
  RotateCcw,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '@/components/ui/input-group';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';

export type PromptStatus = 'ready' | 'submitted' | 'streaming' | 'error';

export function Conversation({
  className,
  children,
}: React.HTMLAttributes<HTMLDivElement>) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [children]);

  return (
    <div
      ref={containerRef}
      role="log"
      aria-live="polite"
      className={cn(
        'flex-1 overflow-y-auto px-5 py-4 space-y-4 font-sans scroll-smooth',
        className
      )}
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
      data-role={from}
      className={cn(
        'flex items-start gap-2.5 font-sans',
        from === 'user' ? 'flex-row-reverse' : 'flex-row',
        className
      )}
    >
      <div
        className={cn(
          'w-7 h-7 rounded-full flex items-center justify-center shrink-0 border mt-0.5',
          from === 'user'
            ? 'bg-blue-600 text-white border-blue-600'
            : 'bg-slate-100 text-slate-700 border-slate-200'
        )}
      >
        {from === 'user' ? (
          <User className="w-3.5 h-3.5" />
        ) : (
          <Sparkles className="w-3.5 h-3.5 text-blue-600" />
        )}
      </div>
      <div
        className={cn(
          'rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed max-w-[88%] min-w-0',
          from === 'user'
            ? 'bg-blue-600 text-white'
            : 'bg-slate-50 text-slate-900 border border-slate-200'
        )}
      >
        {children}
      </div>
    </div>
  );
}

export function MessageActions({
  className,
  children,
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('flex items-center gap-1 pt-1.5', className)}>
      {children}
    </div>
  );
}

export function MessageAction({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      title={label}
      className="h-6 px-2 text-[11px] font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-200/60"
    >
      {children}
    </Button>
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
        'h-7 px-2.5 text-xs font-medium rounded-full border-slate-200 bg-white text-slate-700 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200',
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
    <form onSubmit={onSubmit} className={cn('font-sans', className)}>
      <InputGroup className="flex-col items-stretch rounded-xl border-slate-300 bg-white shadow-xs focus-within:border-blue-500">
        {children}
      </InputGroup>
    </form>
  );
}

export function PromptInputAttachments({
  className,
  children,
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <InputGroupAddon
      align="block-start"
      className={cn('flex-wrap justify-start gap-1.5 px-3 pt-2.5 pb-1', className)}
    >
      {children}
    </InputGroupAddon>
  );
}

export function PromptInputAttachment({
  name,
  sizeLabel,
  onRemove,
  disabled,
}: {
  name: string;
  sizeLabel?: string;
  onRemove: () => void;
  disabled?: boolean;
}) {
  return (
    <Badge
      variant="secondary"
      className="gap-1.5 py-1 pl-2 pr-1 rounded-md bg-blue-50 text-blue-800 border border-blue-200 font-normal"
    >
      <Paperclip className="w-3 h-3 shrink-0 text-blue-600" />
      <span className="max-w-[200px] truncate text-xs font-medium">{name}</span>
      {sizeLabel && (
        <span className="text-[10px] text-blue-600/80 tabular-nums">{sizeLabel}</span>
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={onRemove}
        aria-label={`Remove attachment ${name}`}
        className="ml-0.5 rounded p-0.5 text-blue-600 hover:bg-blue-100 hover:text-blue-900 disabled:opacity-40"
      >
        <X className="w-3 h-3" />
      </button>
    </Badge>
  );
}

export function PromptInputTextarea({
  className,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <InputGroupTextarea
      rows={2}
      className={cn(
        'min-h-[56px] max-h-[140px] px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400',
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
    <InputGroupAddon
      align="block-end"
      className={cn('justify-between px-2.5 pb-2 pt-1 border-t border-slate-100', className)}
    >
      {children}
    </InputGroupAddon>
  );
}

export function PromptInputSubmit({
  status = 'ready',
  disabled,
  onStop,
}: {
  status?: PromptStatus;
  disabled?: boolean;
  onStop?: () => void;
}) {
  const isBusy = status === 'submitted' || status === 'streaming';

  if (isBusy && onStop) {
    return (
      <InputGroupButton
        type="button"
        variant="outline"
        size="sm"
        onClick={onStop}
        className="h-7 px-2.5 rounded-lg border-red-200 bg-red-50 text-red-700 hover:bg-red-100 text-xs font-medium"
      >
        <Square className="w-3 h-3 fill-current" />
        <span>Stop</span>
      </InputGroupButton>
    );
  }

  return (
    <InputGroupButton
      type="submit"
      variant="default"
      size="sm"
      disabled={disabled || isBusy}
      className="h-7 px-3 rounded-lg bg-blue-600 text-white hover:bg-blue-700 text-xs font-semibold disabled:opacity-50"
    >
      {isBusy ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      ) : (
        <ArrowUp className="w-3.5 h-3.5" />
      )}
      <span>Send</span>
    </InputGroupButton>
  );
}

export type ToolActivityState = 'running' | 'completed' | 'error' | 'aborted';

export function ToolActivity({
  name,
  state,
  detail,
  children,
}: {
  name: string;
  state: ToolActivityState;
  detail?: string;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);

  const badgeProps =
    state === 'running'
      ? { label: 'Running', className: 'bg-blue-50 text-blue-700 border-blue-200' }
      : state === 'completed'
      ? { label: 'Completed', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
      : state === 'aborted'
      ? { label: 'Stopped', className: 'bg-slate-100 text-slate-600 border-slate-200' }
      : { label: 'Failed', className: 'bg-red-50 text-red-700 border-red-200' };

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-50 transition-colors"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              {state === 'running' ? (
                <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0" />
              ) : (
                <Wrench className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              )}
              <span className="text-xs font-medium text-slate-800 truncate">{name}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 shrink-0">
              <Badge
                variant="outline"
                className={cn('text-[10px] font-medium px-1.5 py-0', badgeProps.className)}
              >
                {badgeProps.label}
              </Badge>
              {(detail || children) && (
                <ChevronDown
                  className={cn(
                    'w-3.5 h-3.5 text-slate-400 transition-transform duration-150',
                    open && 'rotate-180'
                  )}
                />
              )}
            </span>
          </button>
        </CollapsibleTrigger>
        {(detail || children) && (
          <CollapsibleContent>
            <Separator />
            <div className="px-3 py-2 text-[11px] text-slate-600 space-y-1 bg-slate-50/60">
              {detail && <p>{detail}</p>}
              {children}
            </div>
          </CollapsibleContent>
        )}
      </div>
    </Collapsible>
  );
}

export function Sources({
  count,
  children,
}: {
  count: number;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  if (count <= 0) return null;

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="pt-1">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 transition-colors"
        >
          <BookOpen className="w-3.5 h-3.5 text-blue-600" />
          <span className="tabular-nums">
            Used {count} {count === 1 ? 'source' : 'sources'}
          </span>
          <ChevronDown
            className={cn(
              'w-3 h-3 text-slate-400 transition-transform duration-150',
              open && 'rotate-180'
            )}
          />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 space-y-1.5">{children}</CollapsibleContent>
    </Collapsible>
  );
}

export function Source({
  referenceCode,
  title,
  note,
}: {
  referenceCode: string;
  title: string;
  note?: string;
}) {
  return (
    <div className="rounded-md border border-slate-200 bg-white px-2.5 py-2 text-[11px] space-y-0.5">
      <div className="flex items-center gap-1.5 flex-wrap">
        <Badge
          variant="outline"
          className="text-[10px] font-semibold px-1.5 py-0 border-slate-200 bg-slate-50 text-slate-700"
        >
          {referenceCode}
        </Badge>
        <span className="font-medium text-slate-800">{title}</span>
      </div>
      {note && <p className="text-slate-500 leading-snug">{note}</p>}
    </div>
  );
}

export function ToolConfirmation({
  title,
  description,
  confirmLabel,
  badgeLabel = 'AI Suggestion',
  applied = false,
  onConfirm,
  onDismiss,
  busy,
  children,
}: {
  title: string;
  description?: string;
  confirmLabel: string;
  badgeLabel?: string;
  applied?: boolean;
  onConfirm: () => void;
  onDismiss?: () => void;
  busy?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-amber-200/90 bg-white p-3 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-900">{title}</div>
          {description && <p className="text-[11px] text-slate-600 mt-0.5">{description}</p>}
        </div>
        <Badge
          variant="outline"
          className="text-[10px] font-medium px-1.5 py-0 border-amber-200 bg-amber-50 text-amber-800 shrink-0"
        >
          {badgeLabel}
        </Badge>
      </div>
      {children}
      <Separator />
      <div className="flex items-center justify-end gap-2">
        {onDismiss && !applied && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={onDismiss}
            className="h-7 px-2.5 text-xs text-slate-600 hover:text-slate-900"
          >
            <X className="w-3 h-3 mr-1" />
            Dismiss
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          disabled={busy || applied}
          onClick={onConfirm}
          className={cn(
            'h-7 px-3 text-xs font-semibold',
            applied
              ? 'bg-emerald-600 text-white hover:bg-emerald-600'
              : 'bg-blue-600 text-white hover:bg-blue-700'
          )}
        >
          {busy ? (
            <Loader2 className="w-3 h-3 animate-spin mr-1" />
          ) : (
            <Check className="w-3 h-3 mr-1" />
          )}
          {confirmLabel}
        </Button>
      </div>
    </div>
  );
}

export function AiErrorAlert({
  title = 'Assistant request failed',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Alert variant="destructive" className="bg-red-50/70 border-red-200 text-red-900 py-2.5">
      <AlertCircle className="w-4 h-4 text-red-600" />
      <AlertTitle className="text-xs font-semibold text-red-900">{title}</AlertTitle>
      <AlertDescription className="text-xs text-red-800/90 space-y-2">
        <p>{message}</p>
        {onRetry && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRetry}
            className="h-7 px-2.5 text-xs border-red-200 bg-white text-red-800 hover:bg-red-50"
          >
            <RotateCcw className="w-3 h-3 mr-1" />
            Retry
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
