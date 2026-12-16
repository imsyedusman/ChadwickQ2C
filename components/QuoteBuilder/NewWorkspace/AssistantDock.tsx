'use client';

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { LayoutChangedMeta, PanelImperativeHandle } from 'react-resizable-panels';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import type { Board } from '@/context/QuoteContext';
import {
  ASSISTANT_DOCK_QUERY,
  ASSISTANT_MAX_WIDTH,
  ASSISTANT_MIN_WIDTH,
  ASSISTANT_PANEL_STORAGE_KEY,
  parseAssistantPanelPreference,
} from '@/lib/assistant-panel';
import { cn } from '@/lib/utils';
import AiAssistantDrawer from './AiAssistantDrawer';

export const ASSISTANT_PANEL_ID = 'estimating-assistant';

function subscribeDocked(onChange: () => void) {
  const query = window.matchMedia(ASSISTANT_DOCK_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function readPreference() {
  try {
    return parseAssistantPanelPreference(window.localStorage.getItem(ASSISTANT_PANEL_STORAGE_KEY));
  } catch {
    return parseAssistantPanelPreference(null);
  }
}

/** Visibility and width of the assistant, remembered on this device when docked. */
export function useAssistantPanel() {
  const docked = useSyncExternalStore(
    subscribeDocked,
    () => window.matchMedia(ASSISTANT_DOCK_QUERY).matches,
    () => false
  );
  const [preference, setPreference] = useState(readPreference);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const open = docked ? preference.open : drawerOpen;

  const update = useCallback((next: Partial<typeof preference>) => {
    setPreference((current) => {
      const merged = { ...current, ...next };
      try {
        window.localStorage.setItem(ASSISTANT_PANEL_STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // Storage can be unavailable; the panel still works for this visit.
      }
      return merged;
    });
  }, []);

  const setOpen = useCallback(
    (next: boolean) => (docked ? update({ open: next }) : setDrawerOpen(next)),
    [docked, update]
  );

  return { docked, open, width: preference.width, setOpen, setWidth: (width: number) => update({ width }) };
}

type AssistantProps = Omit<React.ComponentProps<typeof AiAssistantDrawer>, 'board'>;

interface AssistantDockProps {
  panel: ReturnType<typeof useAssistantPanel>;
  boards: Board[];
  activeBoard: Board | null;
  navRevealed: boolean;
  assistant: AssistantProps;
  children: React.ReactNode;
}

/**
 * One DOM position for every screen size, so hiding, resizing or crossing the
 * breakpoint never remounts a conversation or aborts a reply.
 */
export default function AssistantDock({
  panel,
  boards,
  activeBoard,
  navRevealed,
  assistant,
  children,
}: AssistantDockProps) {
  const { docked, open, width, setOpen, setWidth } = panel;
  const { quoteId } = assistant;
  const panelRef = useRef<PanelImperativeHandle | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<Element | null>(null);
  const [visited, setVisited] = useState<string[]>([]);
  const activeId = activeBoard?.id ?? '';

  // A conversation is mounted the first time its board is seen with the assistant open.
  if (open && activeId && !visited.includes(activeId)) setVisited([...visited, activeId]);

  useEffect(() => {
    const handle = panelRef.current;
    if (!handle) return;
    if (docked && open) handle.resize(width);
    else handle.collapse();
  }, [docked, open, width]);

  // Move focus into the assistant when it opens and hand it back when it closes.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open === wasOpen.current) return;
    wasOpen.current = open;
    const content = contentRef.current;
    if (open) {
      openerRef.current = document.activeElement;
      const frame = requestAnimationFrame(() =>
        content?.querySelector<HTMLTextAreaElement>('[data-active-board] textarea')?.focus()
      );
      return () => cancelAnimationFrame(frame);
    }
    if (content?.contains(document.activeElement) || document.activeElement === document.body) {
      (openerRef.current as HTMLElement | null)?.focus?.();
    }
  }, [open]);

  const overlay = !docked && open;
  useEffect(() => {
    if (!overlay) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => {
      // Escape belongs to any dialog opened on top of the drawer.
      const target = event.target as Node;
      const ours = target === document.body || contentRef.current?.contains(target);
      if (event.key === 'Escape' && !event.defaultPrevented && ours) setOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [overlay, setOpen]);

  const handleLayoutChanged = (_layout: unknown, meta: LayoutChangedMeta) => {
    if (!docked || !meta.isUserInteraction) return;
    // Keyboard resizing reports before the DOM has the new size, so read it next frame.
    requestAnimationFrame(() => {
      const size = panelRef.current?.getSize().inPixels ?? 0;
      if (size > 0) setWidth(Math.round(size));
      else setOpen(false);
    });
  };

  return (
    <ResizablePanelGroup onLayoutChanged={handleLayoutChanged} style={{ overflow: 'visible' }}>
      <ResizablePanel id="estimating-workspace" minSize={docked ? 840 : 0} style={{ overflow: 'visible' }}>
        <div inert={overlay}>{children}</div>
      </ResizablePanel>
      <ResizableHandle
        withHandle
        aria-label="Resize assistant"
        disabled={!docked || !open}
        className={cn('print:hidden', (!docked || !open) && 'hidden')}
      />
      <ResizablePanel
        id="estimating-assistant-panel"
        panelRef={panelRef}
        collapsible
        collapsedSize={0}
        defaultSize={docked && open ? width : 0}
        minSize={docked ? ASSISTANT_MIN_WIDTH : 0}
        maxSize={ASSISTANT_MAX_WIDTH}
        groupResizeBehavior="preserve-pixel-size"
        style={{ overflow: 'visible' }}
      >
        {overlay && (
          <div
            aria-hidden="true"
            className="fixed inset-0 z-50 bg-black/50 animate-in fade-in-0 duration-200 motion-reduce:animate-none print:hidden"
            onClick={() => setOpen(false)}
          />
        )}
        <aside
          id={ASSISTANT_PANEL_ID}
          aria-label="Estimating Assistant"
          role={overlay ? 'dialog' : undefined}
          aria-modal={overlay || undefined}
          inert={!open}
          className={cn(
            'overflow-hidden bg-card print:hidden',
            docked
              ? cn('sticky', navRevealed ? 'top-10 h-[calc(100dvh-2.5rem)]' : 'top-0 h-dvh')
              : cn(
                  'fixed inset-y-0 right-0 z-50 w-[520px] max-w-[96vw] border-l border-border shadow-lg',
                  'duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none',
                  // Visibility only lags on the way out, so the textarea can take focus on the way in.
                  open ? 'transition-[translate]' : 'translate-x-full transition-[translate,visibility]'
                ),
            !open && 'invisible'
          )}
        >
          {/* Keeps its width while hidden so the transcript does not reflow and lose its scroll position. */}
          <div
            ref={contentRef}
            className={cn('relative h-full', docked && open && 'animate-in fade-in [animation-duration:var(--motion-base)] motion-reduce:animate-none')}
            style={docked ? { minWidth: open ? ASSISTANT_MIN_WIDTH : width } : undefined}
          >
            {boards
              .filter((entry) => visited.includes(entry.id))
              .map((entry) => (
                <div
                  key={`${quoteId}:${entry.id}`}
                  data-active-board={entry.id === activeId || undefined}
                  className={cn('absolute inset-0 flex flex-col', entry.id !== activeId && 'invisible')}
                >
                  <AiAssistantDrawer {...assistant} board={entry} />
                </div>
              ))}
          </div>
        </aside>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
