export const ASSISTANT_PANEL_STORAGE_KEY = 'q2c_assistant_panel';
export const ASSISTANT_MIN_WIDTH = 360;
export const ASSISTANT_MAX_WIDTH = 720;
export const ASSISTANT_DEFAULT_WIDTH = 420;
/** Below this viewport width the assistant is an overlay drawer. */
export const ASSISTANT_DOCK_QUERY = '(min-width: 1280px)';

export interface AssistantPanelPreference {
  open: boolean;
  width: number;
}

export function parseAssistantPanelPreference(raw: string | null): AssistantPanelPreference {
  let value: { open?: unknown; width?: unknown } | null = null;
  try {
    value = raw ? JSON.parse(raw) : null;
  } catch {
    // Unreadable storage falls back to the defaults.
  }
  const width = typeof value?.width === 'number' ? value.width : ASSISTANT_DEFAULT_WIDTH;
  return {
    open: value?.open === true,
    width: Math.round(Math.min(ASSISTANT_MAX_WIDTH, Math.max(ASSISTANT_MIN_WIDTH, width))),
  };
}
