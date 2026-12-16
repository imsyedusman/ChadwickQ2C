import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ASSISTANT_DEFAULT_WIDTH,
  ASSISTANT_MAX_WIDTH,
  ASSISTANT_MIN_WIDTH,
  parseAssistantPanelPreference,
} from '../../lib/assistant-panel';

const root = path.resolve(__dirname, '..', '..');
const readSrc = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('assistant preference defaults to hidden and tolerates bad storage', () => {
  const fallback = { open: false, width: ASSISTANT_DEFAULT_WIDTH };
  assert.deepEqual(parseAssistantPanelPreference(null), fallback);
  assert.deepEqual(parseAssistantPanelPreference('not json'), fallback);
  assert.deepEqual(parseAssistantPanelPreference('null'), fallback);
  assert.deepEqual(parseAssistantPanelPreference('{"open":"yes","width":"wide"}'), fallback);
});

test('assistant preference restores visibility and clamps width', () => {
  assert.deepEqual(parseAssistantPanelPreference('{"open":true,"width":480.4}'), { open: true, width: 480 });
  assert.equal(parseAssistantPanelPreference('{"width":10}').width, ASSISTANT_MIN_WIDTH);
  assert.equal(parseAssistantPanelPreference('{"width":5000}').width, ASSISTANT_MAX_WIDTH);
});

test('the assistant docks in the official shadcn Resizable without a modal drawer', () => {
  const resizable = readSrc('components/ui/resizable.tsx');
  assert.match(resizable, /react-resizable-panels/);
  const dock = readSrc('components/QuoteBuilder/NewWorkspace/AssistantDock.tsx');
  assert.match(dock, /@\/components\/ui\/resizable/);
  assert.doesNotMatch(dock, /components\/ui\/sheet/);
  const drawer = readSrc('components/QuoteBuilder/NewWorkspace/AiAssistantDrawer.tsx');
  assert.doesNotMatch(drawer, /components\/ui\/sheet/);
});

test('each visited board keeps its own mounted conversation', () => {
  const dock = readSrc('components/QuoteBuilder/NewWorkspace/AssistantDock.tsx');
  assert.match(dock, /key=\{`\$\{quoteId\}:\$\{entry\.id\}`\}/);
  const drawer = readSrc('components/QuoteBuilder/NewWorkspace/AiAssistantDrawer.tsx');
  // History loads once per instance, never again on hide and reopen.
  assert.doesNotMatch(drawer, /isOpen/);
});
