/**
 * Pure, browser-safe drawing canvas viewport math and keyboard navigation helpers.
 * Preserves crisp vector SVG scaling and deterministic zoom/pan state across
 * fullscreen transitions and component inspection.
 */

export interface DrawingViewportState {
  zoom: number;
  panX: number;
  panY: number;
}

export const MIN_DRAWING_ZOOM = 0.25;
export const MAX_DRAWING_ZOOM = 4;
export const ZOOM_BUTTON_STEP = 0.2;
export const PAN_KEYBOARD_STEP = 48;

export function clampDrawingZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  const clamped = Math.min(MAX_DRAWING_ZOOM, Math.max(MIN_DRAWING_ZOOM, zoom));
  return Math.round(clamped * 100) / 100;
}

export function computeFitToScreenViewport(params: {
  containerWidth: number;
  containerHeight: number;
  contentWidth: number;
  contentHeight: number;
  padding?: number;
  maxAutoZoom?: number;
}): DrawingViewportState {
  const {
    containerWidth,
    containerHeight,
    contentWidth,
    contentHeight,
    padding = 32,
    maxAutoZoom = 2.2,
  } = params;

  if (
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    contentWidth <= 0 ||
    contentHeight <= 0
  ) {
    return { zoom: 1, panX: 0, panY: 0 };
  }

  const availW = Math.max(80, containerWidth - padding * 2);
  const availH = Math.max(80, containerHeight - padding * 2);
  const rawZoom = Math.min(availW / contentWidth, availH / contentHeight, maxAutoZoom);
  const zoom = clampDrawingZoom(rawZoom);
  const scaledW = contentWidth * zoom;
  const scaledH = contentHeight * zoom;

  return {
    zoom,
    panX: Math.round((containerWidth - scaledW) / 2),
    panY: Math.round((containerHeight - scaledH) / 2),
  };
}

export function computeCenteredViewportAtZoom(params: {
  containerWidth: number;
  containerHeight: number;
  contentWidth: number;
  contentHeight: number;
  zoom: number;
}): DrawingViewportState {
  const zoom = clampDrawingZoom(params.zoom);
  const scaledW = params.contentWidth * zoom;
  const scaledH = params.contentHeight * zoom;
  return {
    zoom,
    panX: Math.round((params.containerWidth - scaledW) / 2),
    panY: Math.round((params.containerHeight - scaledH) / 2),
  };
}

export function zoomAroundPoint(
  viewport: DrawingViewportState,
  nextZoomRaw: number,
  anchorX: number,
  anchorY: number
): DrawingViewportState {
  const nextZoom = clampDrawingZoom(nextZoomRaw);
  if (nextZoom === viewport.zoom) return viewport;

  const worldX = (anchorX - viewport.panX) / viewport.zoom;
  const worldY = (anchorY - viewport.panY) / viewport.zoom;

  return {
    zoom: nextZoom,
    panX: Math.round(anchorX - worldX * nextZoom),
    panY: Math.round(anchorY - worldY * nextZoom),
  };
}

export function panViewport(
  viewport: DrawingViewportState,
  dx: number,
  dy: number
): DrawingViewportState {
  return {
    zoom: viewport.zoom,
    panX: Math.round(viewport.panX + dx),
    panY: Math.round(viewport.panY + dy),
  };
}

export function applyDrawingKeyboardShortcut(
  viewport: DrawingViewportState,
  key: string,
  context: {
    containerWidth: number;
    containerHeight: number;
    contentWidth: number;
    contentHeight: number;
    isFullscreen?: boolean;
  }
): {
  handled: boolean;
  viewport: DrawingViewportState;
  action?: 'zoom_in' | 'zoom_out' | 'fit' | 'reset' | 'pan' | 'exit_fullscreen';
} {
  const centerX = context.containerWidth / 2;
  const centerY = context.containerHeight / 2;

  if (key === '+' || key === '=') {
    return {
      handled: true,
      viewport: zoomAroundPoint(viewport, viewport.zoom + ZOOM_BUTTON_STEP, centerX, centerY),
      action: 'zoom_in',
    };
  }
  if (key === '-' || key === '_') {
    return {
      handled: true,
      viewport: zoomAroundPoint(viewport, viewport.zoom - ZOOM_BUTTON_STEP, centerX, centerY),
      action: 'zoom_out',
    };
  }
  if (key === '0') {
    return {
      handled: true,
      viewport: computeCenteredViewportAtZoom({
        ...context,
        zoom: 1,
      }),
      action: 'reset',
    };
  }
  if (key === 'f' || key === 'F') {
    return {
      handled: true,
      viewport: computeFitToScreenViewport({
        containerWidth: context.containerWidth,
        containerHeight: context.containerHeight,
        contentWidth: context.contentWidth,
        contentHeight: context.contentHeight,
      }),
      action: 'fit',
    };
  }
  if (key === 'ArrowLeft') {
    return {
      handled: true,
      viewport: panViewport(viewport, PAN_KEYBOARD_STEP, 0),
      action: 'pan',
    };
  }
  if (key === 'ArrowRight') {
    return {
      handled: true,
      viewport: panViewport(viewport, -PAN_KEYBOARD_STEP, 0),
      action: 'pan',
    };
  }
  if (key === 'ArrowUp') {
    return {
      handled: true,
      viewport: panViewport(viewport, 0, PAN_KEYBOARD_STEP),
      action: 'pan',
    };
  }
  if (key === 'ArrowDown') {
    return {
      handled: true,
      viewport: panViewport(viewport, 0, -PAN_KEYBOARD_STEP),
      action: 'pan',
    };
  }
  if (key === 'Escape' && context.isFullscreen) {
    return {
      handled: true,
      viewport,
      action: 'exit_fullscreen',
    };
  }

  return { handled: false, viewport };
}
