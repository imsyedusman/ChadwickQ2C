'use client';

import * as React from 'react';
import {
  Sparkles,
  User,
  ArrowUp,
  Square,
  Loader2,
  Check,
  CheckCircle2,
  X,
  ChevronDown,
  BookOpen,
  Wrench,
  Paperclip,
  AlertCircle,
  RotateCcw,
  Database,
  FileSearch,
  Layers,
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
  const pinnedToBottomRef = React.useRef(true);

  const handleScroll = React.useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    pinnedToBottomRef.current = distanceFromBottom < 120;
  }, []);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || !pinnedToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [children]);

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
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
            : 'bg-muted text-foreground/85 border-border'
        )}
      >
        {from === 'user' ? (
          <User className="w-3.5 h-3.5" />
        ) : (
          <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
        )}
      </div>
      <div
        className={cn(
          'rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed max-w-[88%] min-w-0',
          from === 'user'
            ? 'bg-blue-600 text-white'
            : 'bg-muted/50 text-foreground border border-border'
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
      className="h-6 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted"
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
        'h-7 px-2.5 text-xs font-medium rounded-full border-border bg-card text-foreground/85 hover:bg-blue-50 dark:bg-blue-950/40 hover:text-blue-700 dark:text-blue-300 hover:border-blue-200 dark:border-blue-800/60',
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
      <InputGroup className="flex-col items-stretch rounded-xl border-input bg-card shadow-xs focus-within:border-blue-500">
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
      className="gap-1.5 py-1 pl-2 pr-1 rounded-md bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 font-normal"
    >
      <Paperclip className="w-3 h-3 shrink-0 text-blue-600 dark:text-blue-400" />
      <span className="max-w-[200px] truncate text-xs font-medium">{name}</span>
      {sizeLabel && (
        <span className="text-[10px] text-blue-600 dark:text-blue-400/80 tabular-nums">{sizeLabel}</span>
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={onRemove}
        aria-label={`Remove attachment ${name}`}
        className="ml-0.5 rounded p-0.5 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/60 hover:text-blue-900 dark:text-blue-300 disabled:opacity-40"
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
        'min-h-[56px] max-h-[140px] px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground',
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
      className={cn('justify-between px-2.5 pb-2 pt-1 border-t border-border', className)}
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
        className="h-7 px-2.5 rounded-lg border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 hover:bg-red-100 text-xs font-medium"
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

export type AiActivityKind =
  | 'board_analysis'
  | 'model_streaming'
  | 'catalog_search'
  | 'attachment_extract';

export interface AiActivityStep {
  id: string;
  kind: AiActivityKind;
  label: string;
  state: ToolActivityState;
  detail?: string;
  items?: string[];
}

function ActivityKindIcon({
  kind,
  state,
}: {
  kind: AiActivityKind;
  state: ToolActivityState;
}) {
  if (state === 'running') {
    return <Loader2 className="w-3.5 h-3.5 text-[#2B95FF] animate-spin shrink-0" />;
  }
  if (state === 'error') {
    return <AlertCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-300 shrink-0" />;
  }
  if (state === 'aborted') {
    return <Square className="w-3 h-3 text-muted-foreground shrink-0" />;
  }
  if (kind === 'catalog_search') {
    return <Database className="w-3.5 h-3.5 text-emerald-600 shrink-0" />;
  }
  if (kind === 'attachment_extract') {
    return <FileSearch className="w-3.5 h-3.5 text-emerald-600 shrink-0" />;
  }
  if (kind === 'board_analysis') {
    return <Layers className="w-3.5 h-3.5 text-emerald-600 shrink-0" />;
  }
  return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />;
}

export function ToolActivity({
  name,
  state,
  detail,
  activities,
  defaultOpen = false,
  children,
}: {
  name: string;
  state: ToolActivityState;
  detail?: string;
  activities?: AiActivityStep[];
  defaultOpen?: boolean;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  const hasSteps = Array.isArray(activities) && activities.length > 0;
  const hasBody = Boolean(detail || children || hasSteps);

  const badgeProps =
    state === 'running'
      ? { label: 'In progress', className: 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/60' }
      : state === 'completed'
      ? { label: 'Completed', className: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60' }
      : state === 'aborted'
      ? { label: 'Stopped', className: 'bg-muted text-muted-foreground border-border' }
      : { label: 'Failed', className: 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800/60' };

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div
        className={cn(
          'rounded-lg border bg-card overflow-hidden transition-colors',
          state === 'running' ? 'border-[#2B95FF]/40' : 'border-border'
        )}
      >
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-muted/60 transition-colors"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              {state === 'running' ? (
                <Loader2 className="w-3.5 h-3.5 text-[#2B95FF] animate-spin shrink-0" />
              ) : state === 'error' ? (
                <AlertCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-300 shrink-0" />
              ) : (
                <Wrench className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              )}
              <span className="text-xs font-medium text-foreground truncate">{name}</span>
              {hasSteps && (
                <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">
                  ({activities.length} {activities.length === 1 ? 'step' : 'steps'})
                </span>
              )}
            </span>
            <span className="inline-flex items-center gap-1.5 shrink-0">
              <Badge
                variant="outline"
                className={cn('text-[10px] font-medium px-1.5 py-0', badgeProps.className)}
              >
                {badgeProps.label}
              </Badge>
              {hasBody && (
                <ChevronDown
                  className={cn(
                    'w-3.5 h-3.5 text-muted-foreground transition-transform duration-150',
                    open && 'rotate-180'
                  )}
                />
              )}
            </span>
          </button>
        </CollapsibleTrigger>
        {hasBody && (
          <CollapsibleContent>
            <Separator />
            <div className="px-3 py-2.5 text-[11px] text-muted-foreground space-y-2 bg-muted/50">
              {hasSteps ? (
                <ol className="space-y-2">
                  {activities.map((step) => (
                    <li key={step.id} className="flex items-start gap-2">
                      <span className="mt-0.5">
                        <ActivityKindIcon kind={step.kind} state={step.state} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-foreground leading-snug">{step.label}</div>
                        {step.detail && (
                          <p className="text-[11px] text-muted-foreground leading-snug mt-0.5 tabular-nums">
                            {step.detail}
                          </p>
                        )}
                        {step.items && step.items.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {step.items.slice(0, 6).map((item, idx) => (
                              <span
                                key={`${step.id}-item-${idx}`}
                                className="inline-block max-w-full truncate px-1.5 py-0.5 rounded bg-card border border-border text-[10px] text-foreground/85"
                                title={item}
                              >
                                {item}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              ) : null}
              {detail && !hasSteps && <p className="tabular-nums">{detail}</p>}
              {children}
            </div>
          </CollapsibleContent>
        )}
      </div>
    </Collapsible>
  );
}

export function StreamingPlaceholder({ label }: { label?: string }) {
  return (
    <div
      className="flex items-center gap-2 py-1 text-xs text-muted-foreground"
      role="status"
      aria-live="polite"
    >
      <span className="inline-flex items-center gap-1" aria-hidden="true">
        <span className="w-1.5 h-1.5 rounded-full bg-[#2B95FF] animate-pulse" />
        <span className="w-1.5 h-1.5 rounded-full bg-[#2B95FF]/70 animate-pulse [animation-delay:150ms]" />
        <span className="w-1.5 h-1.5 rounded-full bg-[#2B95FF]/40 animate-pulse [animation-delay:300ms]" />
      </span>
      <span>{label || 'Preparing response...'}</span>
    </div>
  );
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex =
    /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold text-foreground">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`c-${keyIdx++}`}
          className="px-1 py-0.5 rounded bg-muted text-foreground text-[12px] font-medium tabular-nums"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`i-${keyIdx++}`} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (match[2] && match[3]) {
      nodes.push(
        <a
          key={`a-${keyIdx++}`}
          href={match[3]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue-700 dark:text-blue-300 underline underline-offset-2 hover:text-blue-900 dark:text-blue-300"
        >
          {match[2]}
        </a>
      );
    } else {
      nodes.push(token);
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

export function AiMarkdown({
  content,
  isStreaming = false,
  className,
}: {
  content: string;
  isStreaming?: boolean;
  className?: string;
}) {
  if (!content) return null;

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <pre
          key={`pre-${blockKey++}`}
          className="rounded-lg border border-border bg-card px-3 py-2 text-[12px] text-foreground overflow-x-auto whitespace-pre-wrap tabular-nums"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2];
      blocks.push(
        <div
          key={`h-${blockKey++}`}
          className={cn(
            'font-semibold text-foreground tracking-tight',
            level === 1 ? 'text-sm mt-2' : level === 2 ? 'text-[13px] mt-1.5' : 'text-xs mt-1'
          )}
        >
          {renderInlineMarkdown(headingText)}
        </div>
      );
      i += 1;
      continue;
    }

    // Pipe table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1].trim())
    ) {
      const splitRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim());

      const headers = splitRow(rawLine);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div
          key={`tbl-${blockKey++}`}
          className="overflow-x-auto rounded-lg border border-border bg-card"
        >
          <table className="w-full text-left border-collapse text-xs tabular-nums">
            <thead>
              <tr className="border-b border-border bg-muted/50 text-muted-foreground">
                {headers.map((h, idx) => (
                  <th key={idx} className="px-2.5 py-1.5 font-semibold">
                    {renderInlineMarkdown(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r, rIdx) => (
                <tr key={rIdx}>
                  {r.map((cell, cIdx) => (
                    <td key={cIdx} className="px-2.5 py-1.5 text-foreground/85">
                      {renderInlineMarkdown(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${blockKey++}`} className="list-disc pl-4 space-y-1 text-foreground">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInlineMarkdown(item)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${blockKey++}`} className="list-decimal pl-4 space-y-1 text-foreground">
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInlineMarkdown(item)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines: string[] = [trimmed];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('```') &&
      !/^(#{1,3})\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push(
      <p key={`p-${blockKey++}`} className="leading-relaxed text-foreground">
        {renderInlineMarkdown(paraLines.join(' '))}
      </p>
    );
  }

  return (
    <div className={cn('space-y-2 text-[13px]', className)}>
      {blocks}
      {isStreaming && (
        <span
          aria-hidden="true"
          className="inline-block w-1.5 h-3.5 align-middle rounded-xs bg-[#2B95FF] animate-pulse ml-0.5"
        />
      )}
    </div>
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
          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <BookOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          <span className="tabular-nums">
            Used {count} {count === 1 ? 'source' : 'sources'}
          </span>
          <ChevronDown
            className={cn(
              'w-3 h-3 text-muted-foreground transition-transform duration-150',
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
    <div className="rounded-md border border-border bg-card px-2.5 py-2 text-[11px] space-y-0.5">
      <div className="flex items-center gap-1.5 flex-wrap">
        <Badge
          variant="outline"
          className="text-[10px] font-semibold px-1.5 py-0 border-border bg-muted/50 text-foreground/85"
        >
          {referenceCode}
        </Badge>
        <span className="font-medium text-foreground">{title}</span>
      </div>
      {note && <p className="text-muted-foreground leading-snug">{note}</p>}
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
    <div className="rounded-lg border border-amber-200/90 dark:border-amber-800/60 bg-card p-3 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-foreground">{title}</div>
          {description && <p className="text-[11px] text-muted-foreground mt-0.5">{description}</p>}
        </div>
        <Badge
          variant="outline"
          className="text-[10px] font-medium px-1.5 py-0 border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 shrink-0"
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
            className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground"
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
    <Alert variant="destructive" className="bg-red-50/70 dark:bg-red-950/40 border-red-200 dark:border-red-800/60 text-red-900 dark:text-red-300 py-2.5">
      <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-300" />
      <AlertTitle className="text-xs font-semibold text-red-900 dark:text-red-300">{title}</AlertTitle>
      <AlertDescription className="text-xs text-red-800 dark:text-red-300/90 space-y-2">
        <p>{message}</p>
        {onRetry && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRetry}
            className="h-7 px-2.5 text-xs border-red-200 dark:border-red-800/60 bg-card text-red-800 dark:text-red-300 hover:bg-red-50 dark:bg-red-950/40"
          >
            <RotateCcw className="w-3 h-3 mr-1" />
            Retry
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
