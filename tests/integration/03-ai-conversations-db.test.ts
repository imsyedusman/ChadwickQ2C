import test from 'node:test';
import assert from 'node:assert/strict';

// Safety guard: MUST run only against an explicit disposable test database
const testDbUrl = process.env.TEST_DATABASE_URL || '';
if (!testDbUrl || !testDbUrl.includes('q2c_test')) {
  throw new Error(
    `Refusing to run DB integration tests without disposable TEST_DATABASE_URL containing "q2c_test". Got: "${testDbUrl}"`
  );
}
process.env.DATABASE_URL = testDbUrl;

import {
  appendAiConversationMessage,
  clearAiConversation,
  listAiConversationMessages,
} from '@/lib/ai-conversation-service';

test('DB Integration (AI Conversations): persists multi-turn history scoped strictly to user, quote and board', async () => {
  const quoteId = 'q-ai-conv-test';
  const boardA = 'b-ai-conv-a';
  const boardB = 'b-ai-conv-b';
  const user1 = 'u-ai-1';
  const user2 = 'u-ai-2';

  await clearAiConversation({ userId: user1, quoteId, boardId: boardA });
  await clearAiConversation({ userId: user2, quoteId, boardId: boardA });
  await clearAiConversation({ userId: user1, quoteId, boardId: boardB });

  // Append 2 turns for user1 on boardA
  await appendAiConversationMessage({
    userId: user1,
    quoteId,
    boardId: boardA,
    role: 'user',
    content: 'Explain the 4.5% uplift on MSB-1',
  });
  await appendAiConversationMessage({
    userId: user1,
    quoteId,
    boardId: boardA,
    role: 'assistant',
    content: 'Custom 1B sheetmetal carries a 4.5% uplift.',
    structuredJson: { mode: 'openai', model: 'gpt-6-luna', summary: 'Custom 1B sheetmetal carries a 4.5% uplift.' },
    model: 'gpt-6-luna',
    mode: 'openai',
    inputTokens: 110,
    outputTokens: 32,
    totalTokens: 142,
    estimatedCostUsd: 0.00006,
    latencyMs: 620,
    status: 'completed',
  });

  // Verify user1 on boardA sees both messages in order with telemetry
  const u1BoardA = await listAiConversationMessages({ userId: user1, quoteId, boardId: boardA });
  assert.equal(u1BoardA.length, 2);
  assert.equal(u1BoardA[0].role, 'user');
  assert.equal(u1BoardA[1].role, 'assistant');
  assert.equal(u1BoardA[1].model, 'gpt-6-luna');
  assert.equal(u1BoardA[1].totalTokens, 142);
  assert.equal(u1BoardA[1].latencyMs, 620);

  // Verify strict isolation: user2 on boardA and user1 on boardB see zero messages
  const u2BoardA = await listAiConversationMessages({ userId: user2, quoteId, boardId: boardA });
  const u1BoardB = await listAiConversationMessages({ userId: user1, quoteId, boardId: boardB });
  assert.equal(u2BoardA.length, 0, 'Other users must not read another user conversation');
  assert.equal(u1BoardB.length, 0, 'Other boards must not mix conversation threads');

  // Verify clear removes history cleanly
  await clearAiConversation({ userId: user1, quoteId, boardId: boardA });
  const afterClear = await listAiConversationMessages({ userId: user1, quoteId, boardId: boardA });
  assert.equal(afterClear.length, 0);
});
