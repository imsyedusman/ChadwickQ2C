import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { requireQuoteEditAccess } from '@/lib/api-auth';
import {
  clearAiConversation,
  listAiConversationMessages,
} from '@/lib/ai-conversation-service';

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!session?.user || !userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const quoteId = (searchParams.get('quoteId') || '').trim();
  const boardId = (searchParams.get('boardId') || '').trim();
  if (!quoteId || !boardId) {
    return NextResponse.json({ error: 'quoteId and boardId are required' }, { status: 400 });
  }

  const accessError = await requireQuoteEditAccess(quoteId);
  if (accessError) return accessError;

  const messages = await listAiConversationMessages({
    userId,
    quoteId,
    boardId,
    limit: 30,
  });

  return NextResponse.json({ messages });
}

export async function DELETE(request: Request) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!session?.user || !userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const quoteId = (searchParams.get('quoteId') || '').trim();
  const boardId = (searchParams.get('boardId') || '').trim();
  if (!quoteId || !boardId) {
    return NextResponse.json({ error: 'quoteId and boardId are required' }, { status: 400 });
  }

  const accessError = await requireQuoteEditAccess(quoteId);
  if (accessError) return accessError;

  await clearAiConversation({ userId, quoteId, boardId });
  return NextResponse.json({ success: true });
}
