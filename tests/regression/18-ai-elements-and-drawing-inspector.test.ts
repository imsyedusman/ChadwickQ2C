import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assertIsolatedEnvironment } from './helpers/in-memory-prisma';

const repoRoot = path.resolve(__dirname, '..', '..');
const readSrc = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Phase 0 Isolation check (AI Elements & Drawing Inspector)', () => {
  assertIsolatedEnvironment();
});

test('Official shadcn primitives are installed and used by AI Elements & AI Assistant Drawer', () => {
  for (const file of [
    'components/ui/badge.tsx',
    'components/ui/collapsible.tsx',
    'components/ui/input-group.tsx',
    'components/ui/separator.tsx',
    'components/ui/alert.tsx',
    'components/ui/sheet.tsx',
    'components/ui/scroll-area.tsx',
    'components/ui/input.tsx',
    'components/ui/textarea.tsx',
  ]) {
    assert.ok(fs.existsSync(path.join(repoRoot, file)), `Expected official shadcn file ${file}`);
  }

  const aiPrimitivesSrc = readSrc('components/ui/ai/index.tsx');
  assert.match(aiPrimitivesSrc, /@\/components\/ui\/badge/);
  assert.match(aiPrimitivesSrc, /@\/components\/ui\/collapsible/);
  assert.match(aiPrimitivesSrc, /@\/components\/ui\/input-group/);
  assert.match(aiPrimitivesSrc, /@\/components\/ui\/alert/);
  assert.match(aiPrimitivesSrc, /@\/components\/ui\/separator/);
  assert.match(aiPrimitivesSrc, /ToolActivity/);
  assert.match(aiPrimitivesSrc, /Sources/);
  assert.match(aiPrimitivesSrc, /PromptInputAttachments/);
  assert.match(aiPrimitivesSrc, /AiErrorAlert/);
  assert.doesNotMatch(aiPrimitivesSrc, /font-mono/);

  const drawerSrc = readSrc('components/QuoteBuilder/NewWorkspace/AiAssistantDrawer.tsx');
  assert.match(drawerSrc, /@\/components\/ui\/sheet/);
  assert.match(drawerSrc, /@\/components\/ui\/badge/);
  assert.match(drawerSrc, /AbortController/);
  assert.match(drawerSrc, /handleStop/);
  assert.match(drawerSrc, /handleRetry/);
  assert.match(drawerSrc, /AI Suggestion/);
  assert.match(drawerSrc, /Verified Catalogue/);
  assert.match(drawerSrc, /\/api\/ai\/assist/);
  assert.match(drawerSrc, /\/api\/ai\/extract-sld/);
  assert.match(drawerSrc, /q2c_ai_history_v2/);
  assert.doesNotMatch(drawerSrc, /font-mono/);
});

test('Drawing Component Details inspector is strictly read-only with Estimating Sheet navigation', () => {
  const inspectorSrc = readSrc('components/QuoteBuilder/NewWorkspace/SelectedElementInspector.tsx');
  assert.doesNotMatch(inspectorSrc, /<input\b/, 'Inspector must not render editable input elements');
  assert.doesNotMatch(inspectorSrc, /onUpdateItem/, 'Inspector must not mutate item pricing or quantities');
  assert.doesNotMatch(inspectorSrc, /onRemoveItem/, 'Inspector must not delete items directly');
  assert.match(inspectorSrc, /Read-only/);
  assert.match(inspectorSrc, /onNavigateToEstimatingItem/);
  assert.match(inspectorSrc, /Open in Estimating Sheet/);
  assert.doesNotMatch(inspectorSrc, /font-mono/);

  const shellSrc = readSrc('components/QuoteBuilder/NewWorkspace/NewWorkspaceShell.tsx');
  assert.match(shellSrc, /onNavigateToEstimatingItem/);
  assert.match(shellSrc, /focusedEstimatingItemId/);
});
