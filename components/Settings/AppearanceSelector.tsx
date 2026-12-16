'use client';

import { Check, Loader2, Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '@/components/Shared/ThemeProvider';
import { cn } from '@/lib/utils';
import type { ThemePreference } from '@/lib/theme-preference';

interface ThemeOption {
  value: ThemePreference;
  label: string;
  description: string;
  icon: typeof Sun;
}

const THEME_OPTIONS: readonly ThemeOption[] = [
  {
    value: 'light',
    label: 'Light',
    description: 'High-clarity light canvas for bright offices and daytime estimating.',
    icon: Sun,
  },
  {
    value: 'dark',
    label: 'Dark',
    description: 'Calm low-glare slate surfaces tuned for prolonged estimating sessions.',
    icon: Moon,
  },
  {
    value: 'system',
    label: 'System',
    description: 'Automatically follows your operating system appearance setting.',
    icon: Monitor,
  },
] as const;

function MiniWorkspacePreview({ variant }: { variant: 'light' | 'dark' | 'system' }) {
  if (variant === 'system') {
    return (
      <div
        aria-hidden="true"
        className="relative h-28 w-full overflow-hidden rounded-lg border border-border bg-[#f8fafc] shadow-xs"
      >
        <div className="grid h-full grid-cols-2">
          {/* Light half */}
          <div className="flex flex-col bg-[#f8fafc] p-2.5">
            <div className="mb-2 flex items-center justify-between border-b border-[#e2e8f0] pb-1.5">
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#2B95FF]" />
                <span className="h-1.5 w-8 rounded-full bg-[#0f172a]/80" />
              </div>
              <span className="h-2.5 w-6 rounded bg-[#0062b8]" />
            </div>
            <div className="grid flex-1 grid-cols-3 gap-1.5">
              <div className="space-y-1 rounded bg-[#ffffff] p-1 border border-[#e2e8f0]">
                <div className="h-1.5 w-full rounded bg-[#0062b8]/20" />
                <div className="h-1.5 w-3/4 rounded bg-[#cbd5e1]" />
                <div className="h-1.5 w-4/5 rounded bg-[#cbd5e1]" />
              </div>
              <div className="col-span-2 space-y-1.5 rounded bg-[#ffffff] p-1.5 border border-[#e2e8f0]">
                <div className="h-1.5 w-2/3 rounded bg-[#0f172a]/70" />
                <div className="h-1.5 w-full rounded bg-[#e2e8f0]" />
                <div className="h-1.5 w-5/6 rounded bg-[#e2e8f0]" />
              </div>
            </div>
          </div>

          {/* Dark half */}
          <div className="flex flex-col border-l border-[#243044] bg-[#0b111b] p-2.5">
            <div className="mb-2 flex items-center justify-between border-b border-[#243044] pb-1.5">
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#2B95FF]" />
                <span className="h-1.5 w-8 rounded-full bg-[#f1f5f9]/85" />
              </div>
              <span className="h-2.5 w-6 rounded bg-[#2B95FF]" />
            </div>
            <div className="grid flex-1 grid-cols-3 gap-1.5">
              <div className="space-y-1 rounded bg-[#111827] p-1 border border-[#243044]">
                <div className="h-1.5 w-full rounded bg-[#2B95FF]/35" />
                <div className="h-1.5 w-3/4 rounded bg-[#334155]" />
                <div className="h-1.5 w-4/5 rounded bg-[#334155]" />
              </div>
              <div className="col-span-2 space-y-1.5 rounded bg-[#111827] p-1.5 border border-[#243044]">
                <div className="h-1.5 w-2/3 rounded bg-[#f1f5f9]/75" />
                <div className="h-1.5 w-full rounded bg-[#243044]" />
                <div className="h-1.5 w-5/6 rounded bg-[#243044]" />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const isDark = variant === 'dark';

  return (
    <div
      aria-hidden="true"
      className={cn(
        'relative flex h-28 w-full flex-col overflow-hidden rounded-lg border p-2.5 shadow-xs',
        isDark
          ? 'border-[#243044] bg-[#0b111b]'
          : 'border-[#e2e8f0] bg-[#f8fafc]'
      )}
    >
      {/* Miniature top bar */}
      <div
        className={cn(
          'mb-2 flex items-center justify-between border-b pb-1.5',
          isDark ? 'border-[#243044]' : 'border-[#e2e8f0]'
        )}
      >
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#2B95FF]" />
          <span
            className={cn(
              'h-1.5 w-12 rounded-full',
              isDark ? 'bg-[#f1f5f9]/85' : 'bg-[#0f172a]/80'
            )}
          />
          <span
            className={cn(
              'h-1.5 w-8 rounded-full',
              isDark ? 'bg-[#64748b]' : 'bg-[#cbd5e1]'
            )}
          />
        </div>
        <span
          className={cn(
            'h-3 w-10 rounded',
            isDark ? 'bg-[#2B95FF]' : 'bg-[#0062b8]'
          )}
        />
      </div>

      {/* Miniature estimating workspace grid */}
      <div className="grid flex-1 grid-cols-12 gap-2">
        <div
          className={cn(
            'col-span-4 space-y-1.5 rounded-md border p-1.5',
            isDark
              ? 'border-[#243044] bg-[#111827]'
              : 'border-[#e2e8f0] bg-[#ffffff]'
          )}
        >
          <div
            className={cn(
              'h-2 w-full rounded',
              isDark ? 'bg-[#2B95FF]/30' : 'bg-[#0062b8]/15'
            )}
          />
          <div
            className={cn(
              'h-1.5 w-4/5 rounded',
              isDark ? 'bg-[#334155]' : 'bg-[#e2e8f0]'
            )}
          />
          <div
            className={cn(
              'h-1.5 w-3/5 rounded',
              isDark ? 'bg-[#334155]' : 'bg-[#e2e8f0]'
            )}
          />
        </div>

        <div
          className={cn(
            'col-span-8 flex flex-col justify-between rounded-md border p-2',
            isDark
              ? 'border-[#243044] bg-[#111827]'
              : 'border-[#e2e8f0] bg-[#ffffff]'
          )}
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span
                className={cn(
                  'h-1.5 w-16 rounded',
                  isDark ? 'bg-[#f1f5f9]/80' : 'bg-[#0f172a]/75'
                )}
              />
              <span
                className={cn(
                  'h-1.5 w-8 rounded',
                  isDark ? 'bg-[#34d399]/70' : 'bg-[#059669]/70'
                )}
              />
            </div>
            <div
              className={cn(
                'h-1.5 w-full rounded',
                isDark ? 'bg-[#243044]' : 'bg-[#e2e8f0]'
              )}
            />
            <div
              className={cn(
                'h-1.5 w-5/6 rounded',
                isDark ? 'bg-[#243044]' : 'bg-[#e2e8f0]'
              )}
            />
          </div>
          <div className="flex items-center justify-between pt-1">
            <span
              className={cn(
                'h-1.5 w-10 rounded',
                isDark ? 'bg-[#475569]' : 'bg-[#cbd5e1]'
              )}
            />
            <span
              className={cn(
                'h-2 w-12 rounded',
                isDark ? 'bg-[#2B95FF]/80' : 'bg-[#0062b8]/85'
              )}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export function AppearanceSelector() {
  const { themePreference, resolvedTheme, systemTheme, isSaving, setThemePreference } = useTheme();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-foreground">Appearance</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Choose how Chadwick Q2C looks on this device. Your preference is saved to your account and synced across devices.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/60 px-3 py-1 text-xs font-medium text-muted-foreground">
          {isSaving ? (
            <>
              <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
              <span>Saving preference...</span>
            </>
          ) : (
            <>
              <span
                className={cn(
                  'size-2 rounded-full',
                  resolvedTheme === 'dark' ? 'bg-[#2B95FF]' : 'bg-[#0062b8]'
                )}
                aria-hidden="true"
              />
              <span>
                Active:{' '}
                <strong className="font-semibold text-foreground capitalize">
                  {resolvedTheme}
                </strong>
                {themePreference === 'system' ? ` (System: ${systemTheme})` : ''}
              </span>
            </>
          )}
        </div>
      </div>

      <div
        role="radiogroup"
        aria-label="Application theme preference"
        className="grid grid-cols-1 gap-4 sm:grid-cols-3"
      >
        {THEME_OPTIONS.map((option) => {
          const Icon = option.icon;
          const isSelected = themePreference === option.value;

          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => void setThemePreference(option.value)}
              className={cn(
                'group flex flex-col rounded-xl border p-3.5 text-left transition-[border-color,background-color,box-shadow] duration-[var(--motion-fast)] ease-[var(--motion-ease)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                isSelected
                  ? 'border-primary bg-primary/[0.06] ring-1 ring-primary/40 shadow-xs'
                  : 'border-border bg-card hover:border-primary/40 hover:bg-muted/40'
              )}
            >
              <MiniWorkspacePreview variant={option.value} />

              <div className="mt-3.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon
                    className={cn(
                      'size-4 shrink-0',
                      isSelected ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground'
                    )}
                    aria-hidden="true"
                  />
                  <span className="text-sm font-semibold text-foreground">{option.label}</span>
                </div>
                <span
                  className={cn(
                    'flex size-5 items-center justify-center rounded-full border transition-colors',
                    isSelected
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-transparent'
                  )}
                  aria-hidden="true"
                >
                  <Check className="size-3 stroke-[2.5]" />
                </span>
              </div>

              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                {option.description}
              </p>
            </button>
          );
        })}
      </div>

      <div className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
        Printed pages and exported documents (tender DOCX, BOM PDF, CSV, and technical drawings) always use crisp light document formatting regardless of your application theme.
      </div>
    </div>
  );
}
