import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MAX_DRAWING_ZOOM,
  MIN_DRAWING_ZOOM,
  applyDrawingKeyboardShortcut,
  clampDrawingZoom,
  computeFitToScreenViewport,
  panViewport,
  zoomAroundPoint,
} from '@/lib/drawing-viewport';

test('Phase 0 Isolation check (Drawing Workspace Redesign)', () => {
  assert.ok(!process.env.DATABASE_URL?.includes('production'));
});

test('clampDrawingZoom enforces min/max zoom bounds cleanly', () => {
  assert.equal(clampDrawingZoom(0.05), MIN_DRAWING_ZOOM);
  assert.equal(clampDrawingZoom(10), MAX_DRAWING_ZOOM);
  assert.equal(clampDrawingZoom(1.234), 1.23);
  assert.equal(clampDrawingZoom(Number.NaN), 1);
});

test('computeFitToScreenViewport scales and centres drawings inside the canvas container', () => {
  const vp = computeFitToScreenViewport({
    containerWidth: 1200,
    containerHeight: 700,
    contentWidth: 1000,
    contentHeight: 548,
    padding: 40,
  });

  assert.ok(vp.zoom > 1 && vp.zoom <= 1.2, `Expected fit zoom ~1.12, got ${vp.zoom}`);
  assert.ok(vp.panX >= 0, 'Centred panX should be non-negative');
  assert.ok(vp.panY >= 0, 'Centred panY should be non-negative');

  // Very wide multi-tier board scales down to fit horizontally
  const wideVp = computeFitToScreenViewport({
    containerWidth: 900,
    containerHeight: 600,
    contentWidth: 2200,
    contentHeight: 548,
    padding: 40,
  });
  assert.ok(wideVp.zoom < 0.5 && wideVp.zoom >= MIN_DRAWING_ZOOM);
});

test('zoomAroundPoint preserves the world coordinate anchored under the cursor', () => {
  const start = { zoom: 1, panX: 100, panY: 50 };
  const anchorX = 400;
  const anchorY = 250;
  const worldBeforeX = (anchorX - start.panX) / start.zoom;
  const worldBeforeY = (anchorY - start.panY) / start.zoom;

  const zoomed = zoomAroundPoint(start, 2, anchorX, anchorY);
  const worldAfterX = (anchorX - zoomed.panX) / zoomed.zoom;
  const worldAfterY = (anchorY - zoomed.panY) / zoomed.zoom;

  assert.equal(zoomed.zoom, 2);
  assert.ok(Math.abs(worldAfterX - worldBeforeX) < 0.01);
  assert.ok(Math.abs(worldAfterY - worldBeforeY) < 0.01);
});

test('panViewport and applyDrawingKeyboardShortcut handle zoom, pan, fit, reset and Escape', () => {
  const base = { zoom: 1, panX: 20, panY: 30 };
  const panned = panViewport(base, 15, -10);
  assert.deepEqual(panned, { zoom: 1, panX: 35, panY: 20 });

  const zoomIn = applyDrawingKeyboardShortcut(base, '+', {
    containerWidth: 1000,
    containerHeight: 600,
    contentWidth: 820,
    contentHeight: 548,
  });
  assert.equal(zoomIn.handled, true);
  assert.ok(zoomIn.viewport.zoom > base.zoom);

  const zoomOut = applyDrawingKeyboardShortcut(base, '-', {
    containerWidth: 1000,
    containerHeight: 600,
    contentWidth: 820,
    contentHeight: 548,
  });
  assert.equal(zoomOut.handled, true);
  assert.ok(zoomOut.viewport.zoom < base.zoom);

  const fit = applyDrawingKeyboardShortcut({ zoom: 2.5, panX: -200, panY: -100 }, 'f', {
    containerWidth: 1000,
    containerHeight: 600,
    contentWidth: 820,
    contentHeight: 548,
  });
  assert.equal(fit.handled, true);
  assert.equal(fit.action, 'fit');
  assert.ok(fit.viewport.zoom < 1.2);

  const reset = applyDrawingKeyboardShortcut({ zoom: 2.5, panX: -200, panY: -100 }, '0', {
    containerWidth: 1000,
    containerHeight: 600,
    contentWidth: 820,
    contentHeight: 548,
  });
  assert.equal(reset.handled, true);
  assert.equal(reset.viewport.zoom, 1);

  const arrowLeft = applyDrawingKeyboardShortcut(base, 'ArrowLeft', {
    containerWidth: 1000,
    containerHeight: 600,
    contentWidth: 820,
    contentHeight: 548,
  });
  assert.equal(arrowLeft.handled, true);
  assert.ok(arrowLeft.viewport.panX > base.panX);

  const esc = applyDrawingKeyboardShortcut(base, 'Escape', {
    containerWidth: 1000,
    containerHeight: 600,
    contentWidth: 820,
    contentHeight: 548,
    isFullscreen: true,
  });
  assert.equal(esc.handled, true);
  assert.equal(esc.action, 'exit_fullscreen');
});

test('Drawing workspace UI contracts enforce collapsible sidebar, fullscreen, zoom/pan, exports, read-only inspector and Inter-only styling', () => {
  const drawingsSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'BoardDrawingsView.tsx'),
    'utf8'
  );
  assert.match(drawingsSrc, /Enclosure Layout/);
  assert.match(drawingsSrc, /SLD/);
  assert.match(drawingsSrc, /onWheel/);
  assert.match(drawingsSrc, /onPointerDown/);
  assert.match(drawingsSrc, /Fit to screen|Fit/i);
  assert.match(drawingsSrc, /Fullscreen|Exit fullscreen/i);
  assert.match(drawingsSrc, /handleDownloadSvg/);
  assert.match(drawingsSrc, /handleDownloadPdf/);
  assert.match(drawingsSrc, /shapeRendering/);
  assert.doesNotMatch(drawingsSrc, /font-mono/);

  const shellSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'NewWorkspaceShell.tsx'),
    'utf8'
  );
  assert.match(shellSrc, /drawingsSidebarCollapsed/);
  assert.match(shellSrc, /z-\[60\]/);
});
