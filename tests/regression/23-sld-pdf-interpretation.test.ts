import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildPreselectionPatchFromSldBoard,
  validateUploadFileHeader,
  type SldExtractedBoard,
} from '@/lib/sld-requirements-model';
import {
  clearSldExtractionCache,
  extractSldRequirements,
} from '@/lib/sld-extractor';
import { DEFAULT_AI_CONFIG } from '@/lib/ai-settings-service';

test('Phase 0 Isolation check (SLD & PDF Interpretation)', () => {
  assert.ok(!process.env.DATABASE_URL?.includes('production'));
});

test('Upload magic-byte validation accepts real PDF/PNG/JPEG/WebP/text and rejects spoofed headers', () => {
  const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF', 'utf8');
  assert.equal(validateUploadFileHeader(validPdf, 'application/pdf').valid, true);

  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  assert.equal(validateUploadFileHeader(validPng, 'image/png').valid, true);

  const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  assert.equal(validateUploadFileHeader(validJpeg, 'image/jpeg').valid, true);

  const validWebp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');
  assert.equal(validateUploadFileHeader(validWebp, 'image/webp').valid, true);

  const validText = Buffer.from('MSB-1 800A 36kA Form 3b', 'utf8');
  assert.equal(validateUploadFileHeader(validText, 'text/plain').valid, true);

  // Spoofed HTML/script claiming to be PDF
  const spoofedPdf = Buffer.from('<script>alert(1)</script>', 'utf8');
  assert.equal(validateUploadFileHeader(spoofedPdf, 'application/pdf').valid, false);

  // Spoofed binary claiming to be PNG
  const spoofedPng = Buffer.from('MZ\x90\x00fake-exe', 'latin1');
  assert.equal(validateUploadFileHeader(spoofedPng, 'image/png').valid, false);

  // Null bytes inside text/plain rejected
  const binaryAsText = Buffer.from([0x4d, 0x5a, 0x00, 0x00, 0x01]);
  assert.equal(validateUploadFileHeader(binaryAsText, 'text/plain').valid, false);
});

test('buildPreselectionPatchFromSldBoard never guesses missing or ambiguous enclosureType or ratings', () => {
  const board: SldExtractedBoard = {
    boardKey: 'MSB-1',
    boardName: 'MSB-1',
    boardType: 'Main Switchboard',
    sourcePages: [1],
    requirements: {
      location: { value: 'Indoor', status: 'explicit', sourcePage: 1, evidence: 'INDOOR MSB' },
      enclosureType: { value: 'Custom', status: 'ambiguous', sourcePage: 1, evidence: 'sheetmetal' },
      ipRating: { value: 'IP42', status: 'explicit', sourcePage: 1, evidence: 'IP42' },
      form: { value: '3b', status: 'inferred', sourcePage: 1, evidence: 'segregated busbars' },
      faultRating: { value: null, status: 'missing', sourcePage: null, evidence: null },
      currentRating: { value: '800A', status: 'explicit', sourcePage: 1, evidence: '800A BUSBAR' },
      ctMetering: { value: 'Yes', status: 'explicit', sourcePage: 1, evidence: 'CT CHAMBER' },
      spd: { value: null, status: 'missing', sourcePage: null, evidence: null },
    },
    devices: [],
    conflicts: [],
    missingSpecifications: ['faultRating', 'spd'],
    notes: [],
  };

  const strictPatch = buildPreselectionPatchFromSldBoard(board);
  assert.deepEqual(strictPatch, {
    location: 'Indoor',
    ipRating: 'IP42',
    currentRating: '800A',
    ctMetering: 'Yes',
  });
  assert.equal(strictPatch?.enclosureType, undefined, 'Ambiguous enclosureType must not be auto-patched');
  assert.equal(strictPatch?.form, undefined, 'Inferred form must not be auto-patched without explicit approval');
  assert.equal(strictPatch?.faultRating, undefined);
});

test('extractSldRequirements supports multi-page multi-board PDFs, untrusted doc framing, catalogue enrichment, unmatched items and caching', async () => {
  clearSldExtractionCache();
  const samplePdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF', 'utf8');
  let fetchCalls = 0;
  let capturedBody: any = null;

  const mockFetch = async (_url: string | URL | Request, init?: RequestInit) => {
    fetchCalls++;
    capturedBody = JSON.parse(String(init?.body || '{}'));
    return new Response(
      JSON.stringify({
        id: 'resp_sld_multi',
        status: 'completed',
        output_text: JSON.stringify({
          pageCountEstimate: 2,
          summary: 'Extracted 2 switchboards (MSB-1 on page 1, DB-L1 on page 2) with 1 fault-rating conflict on MSB-1.',
          boards: [
            {
              boardKey: 'MSB-1',
              boardName: 'MSB-1',
              boardType: 'Main Switchboard',
              sourcePages: [1],
              requirements: {
                location: { value: 'Indoor', status: 'explicit', sourcePage: 1, evidence: 'INDOOR MSB-1' },
                enclosureType: { value: null, status: 'missing', sourcePage: null, evidence: null },
                ipRating: { value: 'IP42', status: 'explicit', sourcePage: 1, evidence: 'IP42' },
                form: { value: '3b', status: 'explicit', sourcePage: 1, evidence: 'FORM 3B' },
                faultRating: { value: '36kA', status: 'ambiguous', sourcePage: 1, evidence: 'Title block 36kA vs note 50kA' },
                currentRating: { value: '800A', status: 'explicit', sourcePage: 1, evidence: '800A MAIN BUS' },
                ctMetering: { value: 'Yes', status: 'explicit', sourcePage: 1, evidence: '800/5A CT METERING' },
                spd: { value: 'Yes', status: 'explicit', sourcePage: 1, evidence: 'TYPE 1+2 SPD' },
              },
              devices: [
                {
                  role: 'incomer',
                  label: 'Main Incomer',
                  deviceType: 'MCCB',
                  ratingAmps: 800,
                  poles: '3P',
                  breakingCapacityKa: 36,
                  tripUnit: 'ELECT',
                  quantity: 1,
                  quantityStatus: 'explicit',
                  brand: null,
                  specifiedPartNumber: null,
                  status: 'explicit',
                  sourcePage: 1,
                  evidence: '1x 800A 3P 36kA ELECT MCCB',
                  searchQuery: '800A 3P 36kA electronic MCCB',
                },
                {
                  role: 'outgoing_feeder',
                  label: 'Mystery Quantum Feeder',
                  deviceType: 'MCCB',
                  ratingAmps: 9999,
                  poles: '3P',
                  breakingCapacityKa: 99,
                  tripUnit: null,
                  quantity: 2,
                  quantityStatus: 'explicit',
                  brand: null,
                  specifiedPartNumber: null,
                  status: 'explicit',
                  sourcePage: 1,
                  evidence: '2x 9999A feeder',
                  searchQuery: '9999A 99kA MCCB',
                },
              ],
              conflicts: [
                {
                  field: 'faultRating',
                  detail: 'Title block states 36kA while general note states 50kA.',
                  sourcePages: [1],
                },
              ],
              missingSpecifications: ['enclosureType'],
              notes: ['Confirm fault rating with consultant before finalising breakers.'],
            },
            {
              boardKey: 'DB-L1',
              boardName: 'DB-L1',
              boardType: 'Distribution Board',
              sourcePages: [2],
              requirements: {
                location: { value: 'Indoor', status: 'explicit', sourcePage: 2, evidence: 'LEVEL 1 RISER' },
                enclosureType: { value: null, status: 'missing', sourcePage: null, evidence: null },
                ipRating: { value: 'IP42', status: 'explicit', sourcePage: 2, evidence: 'IP42' },
                form: { value: '2b', status: 'explicit', sourcePage: 2, evidence: 'FORM 2B' },
                faultRating: { value: '25kA', status: 'explicit', sourcePage: 2, evidence: '25kA' },
                currentRating: { value: '250A', status: 'explicit', sourcePage: 2, evidence: '250A' },
                ctMetering: { value: 'No', status: 'inferred', sourcePage: 2, evidence: 'No CT shown' },
                spd: { value: null, status: 'missing', sourcePage: null, evidence: null },
              },
              devices: [
                {
                  role: 'incomer',
                  label: 'DB-L1 Main Switch',
                  deviceType: 'MCCB',
                  ratingAmps: 250,
                  poles: '3P',
                  breakingCapacityKa: 25,
                  tripUnit: 'TM',
                  quantity: 1,
                  quantityStatus: 'explicit',
                  brand: null,
                  specifiedPartNumber: null,
                  status: 'explicit',
                  sourcePage: 2,
                  evidence: '250A 3P 25kA TM MCCB',
                  searchQuery: '250A 3P 25kA TM MCCB',
                },
              ],
              conflicts: [],
              missingSpecifications: ['enclosureType', 'spd'],
              notes: [],
            },
          ],
          uncertainties: ['MSB-1 fault rating is conflicting across page 1 annotations.'],
          disclaimer: 'Advisory extraction only. Confirm all specs and products before applying.',
        }),
        usage: { input_tokens: 1800, output_tokens: 650, total_tokens: 2450 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const mockCatalogMatch = async (query: string) => {
    if (query.includes('9999A')) return [];
    return [
      {
        id: `cat-${query.slice(0, 4)}`,
        partNumber: query.includes('800A') ? 'LV432893' : 'LV431630',
        description: query.includes('800A') ? 'NS800N 800A 3P Electronic MCCB' : 'NSX250F 250A 3P TM MCCB',
        category: 'Switchboard',
        subcategory: 'Circuit Breakers > MCCB',
        unitPrice: query.includes('800A') ? 2450 : 680,
        labourHours: 1.5,
        matchReasons: ['Rating & poles matched'],
        dependencies: [],
        isComposite: false,
        pairedBasePartNumber: null,
      },
    ];
  };

  const res1 = await extractSldRequirements({
    quoteId: 'q-sld-1',
    boardId: 'b-sld-1',
    filename: 'multi-board-sld.pdf',
    mimeType: 'application/pdf',
    buffer: samplePdf,
    notes: 'Focus on MSB-1 and DB-L1',
    config: DEFAULT_AI_CONFIG,
    apiKey: 'test-key',
    fetchImpl: mockFetch as typeof fetch,
    catalogMatcher: mockCatalogMatch,
  });

  assert.equal(fetchCalls, 1);
  assert.equal(capturedBody.model, 'gpt-6.2-sol');
  assert.equal(capturedBody.store, false);
  assert.equal(capturedBody.text.format.type, 'json_schema');
  assert.match(capturedBody.input[0].content, /UNTRUSTED/i);
  assert.equal(res1.cached, false);
  assert.equal(res1.extraction.boards.length, 2);
  assert.equal(res1.extraction.boards[0].conflicts.length, 1);
  assert.equal(res1.extraction.boards[0].devices[0].matchedCatalogProducts.length, 1);
  assert.equal(res1.extraction.boards[0].devices[1].matchedCatalogProducts.length, 0, 'Unmatched device must return 0 matches');
  assert.equal(res1.preselectionPatch?.faultRating, undefined, 'Ambiguous faultRating must not be auto-applied');
  assert.equal(res1.preselectionPatch?.currentRating, '800A');

  // Second call with identical file + notes hits cache (0 extra API calls!)
  const res2 = await extractSldRequirements({
    quoteId: 'q-sld-1',
    boardId: 'b-sld-1',
    filename: 'multi-board-sld.pdf',
    mimeType: 'application/pdf',
    buffer: samplePdf,
    notes: 'Focus on MSB-1 and DB-L1',
    config: DEFAULT_AI_CONFIG,
    apiKey: 'test-key',
    fetchImpl: mockFetch as typeof fetch,
    catalogMatcher: mockCatalogMatch,
  });
  assert.equal(fetchCalls, 1, 'Unchanged document must reuse cached extraction without calling OpenAI again');
  assert.equal(res2.cached, true);
  assert.equal(res2.telemetry.totalTokens, 0);
});

test('SLD extraction API and Review UI contracts enforce auth, magic-byte validation, editable confirmation and Inter-only styling', () => {
  const routeSrc = fs.readFileSync(
    path.join(process.cwd(), 'app', 'api', 'ai', 'extract-sld', 'route.ts'),
    'utf8'
  );
  assert.match(routeSrc, /getServerSession/);
  assert.match(routeSrc, /requireQuoteEditAccess/);
  assert.match(routeSrc, /validateUploadFileHeader/);
  assert.match(routeSrc, /acquireInFlightAiRequest/);
  assert.match(routeSrc, /extractSldRequirements/);

  const reviewSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'SldExtractionReviewCard.tsx'),
    'utf8'
  );
  assert.match(reviewSrc, /Editable Extraction Review/);
  assert.match(reviewSrc, /Apply Approved Setup/);
  assert.match(reviewSrc, /Conflicting requirements detected/);
  assert.match(reviewSrc, /No verified catalogue match/);
  assert.doesNotMatch(reviewSrc, /font-mono/);

  const drawerSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'AiAssistantDrawer.tsx'),
    'utf8'
  );
  assert.match(drawerSrc, /<SldExtractionReviewCard/);
});
