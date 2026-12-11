import crypto from 'node:crypto';
import prisma from './prisma';

if (typeof window !== 'undefined') {
  throw new Error('lib/ai-conversation-service.ts is server-only and cannot be imported in client components.');
}

export interface PersistedAiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  structuredJson: any | null;
  model: string | null;
  mode: string | null;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  status: string;
  attachmentName: string | null;
  createdAt: string;
}

export async function getOrCreateAiConversation(params: {
  userId: string;
  quoteId: string;
  boardId: string;
}): Promise<{ id: string } | null> {
  try {
    const existing = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "AiConversation"
      WHERE "userId" = ${params.userId}
        AND "quoteId" = ${params.quoteId}
        AND "boardId" = ${params.boardId}
      LIMIT 1
    `;
    if (existing[0]) return existing[0];

    const newId = crypto.randomUUID();
    await prisma.$executeRaw`
      INSERT INTO "AiConversation" ("id", "userId", "quoteId", "boardId", "createdAt", "updatedAt")
      VALUES (${newId}, ${params.userId}, ${params.quoteId}, ${params.boardId}, NOW(), NOW())
      ON CONFLICT ("userId", "quoteId", "boardId") DO NOTHING
    `;

    const resolved = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "AiConversation"
      WHERE "userId" = ${params.userId}
        AND "quoteId" = ${params.quoteId}
        AND "boardId" = ${params.boardId}
      LIMIT 1
    `;
    return resolved[0] || null;
  } catch {
    return null;
  }
}

export async function listAiConversationMessages(params: {
  userId: string;
  quoteId: string;
  boardId: string;
  limit?: number;
}): Promise<PersistedAiMessage[]> {
  try {
    const convRows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "AiConversation"
      WHERE "userId" = ${params.userId}
        AND "quoteId" = ${params.quoteId}
        AND "boardId" = ${params.boardId}
      LIMIT 1
    `;
    const convId = convRows[0]?.id;
    if (!convId) return [];

    const take = Math.max(1, Math.min(50, params.limit ?? 30));
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT "id", "role", "content", "structuredJson", "model", "mode",
             "inputTokens", "outputTokens", "totalTokens", "estimatedCostUsd",
             "latencyMs", "status", "attachmentName", "createdAt"
      FROM "AiMessage"
      WHERE "conversationId" = ${convId}
      ORDER BY "createdAt" DESC
      LIMIT ${take}
    `;

    return rows.reverse().map((r) => ({
      id: String(r.id),
      role: r.role === 'user' ? 'user' : 'assistant',
      content: String(r.content || ''),
      structuredJson: r.structuredJson ?? null,
      model: typeof r.model === 'string' ? r.model : null,
      mode: typeof r.mode === 'string' ? r.mode : null,
      inputTokens: Number(r.inputTokens) || 0,
      outputTokens: Number(r.outputTokens) || 0,
      totalTokens: Number(r.totalTokens) || 0,
      estimatedCostUsd: Number(r.estimatedCostUsd) || 0,
      latencyMs: Number(r.latencyMs) || 0,
      status: String(r.status || 'completed'),
      attachmentName: typeof r.attachmentName === 'string' ? r.attachmentName : null,
      createdAt: new Date(r.createdAt as string | Date).toISOString(),
    }));
  } catch {
    return [];
  }
}

export async function appendAiConversationMessage(params: {
  userId: string;
  quoteId: string;
  boardId: string;
  role: 'user' | 'assistant';
  content: string;
  structuredJson?: any;
  model?: string | null;
  mode?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  estimatedCostUsd?: number;
  latencyMs?: number;
  status?: string;
  attachmentName?: string | null;
}): Promise<PersistedAiMessage | null> {
  try {
    const conv = await getOrCreateAiConversation({
      userId: params.userId,
      quoteId: params.quoteId,
      boardId: params.boardId,
    });
    if (!conv) return null;

    const msgId = crypto.randomUUID();
    const jsonPayload =
      params.structuredJson !== undefined && params.structuredJson !== null
        ? JSON.stringify(params.structuredJson)
        : null;
    const inputTokens = Math.max(0, Number(params.inputTokens) || 0);
    const outputTokens = Math.max(0, Number(params.outputTokens) || 0);
    const totalTokens = Math.max(0, Number(params.totalTokens) || inputTokens + outputTokens);
    const estimatedCostUsd = Number(params.estimatedCostUsd) || 0;
    const latencyMs = Math.max(0, Math.round(Number(params.latencyMs) || 0));
    const status = params.status || 'completed';

    await prisma.$executeRaw`
      INSERT INTO "AiMessage" (
        "id", "conversationId", "role", "content", "structuredJson",
        "model", "mode", "inputTokens", "outputTokens", "totalTokens",
        "estimatedCostUsd", "latencyMs", "status", "attachmentName", "createdAt"
      )
      VALUES (
        ${msgId}, ${conv.id}, ${params.role}, ${params.content},
        ${jsonPayload}::jsonb,
        ${params.model ?? null}, ${params.mode ?? null},
        ${inputTokens}, ${outputTokens}, ${totalTokens},
        ${estimatedCostUsd}, ${latencyMs}, ${status}, ${params.attachmentName ?? null}, NOW()
      )
    `;

    await prisma.$executeRaw`
      UPDATE "AiConversation"
      SET "updatedAt" = NOW()
      WHERE "id" = ${conv.id}
    `;

    return {
      id: msgId,
      role: params.role,
      content: params.content,
      structuredJson: params.structuredJson ?? null,
      model: params.model ?? null,
      mode: params.mode ?? null,
      inputTokens,
      outputTokens,
      totalTokens,
      estimatedCostUsd,
      latencyMs,
      status,
      attachmentName: params.attachmentName ?? null,
      createdAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function clearAiConversation(params: {
  userId: string;
  quoteId: string;
  boardId: string;
}): Promise<boolean> {
  try {
    await prisma.$executeRaw`
      DELETE FROM "AiConversation"
      WHERE "userId" = ${params.userId}
        AND "quoteId" = ${params.quoteId}
        AND "boardId" = ${params.boardId}
    `;
    return true;
  } catch {
    return false;
  }
}
