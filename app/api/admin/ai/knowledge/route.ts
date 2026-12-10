import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import {
  createKnowledgeEntry,
  deleteKnowledgeEntry,
  listKnowledgeEntries,
  VALID_KNOWLEDGE_CATEGORIES,
  type KnowledgeCategory,
} from '@/lib/ai-knowledge-service';

export async function GET() {
  const authError = await requireAdmin();
  if (authError) return authError;
  const entries = await listKnowledgeEntries(false);
  return NextResponse.json({ entries });
}

export async function POST(request: Request) {
  const authError = await requireAdmin();
  if (authError) return authError;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const referenceCode = typeof body.referenceCode === 'string' ? body.referenceCode.trim() : '';
  const summary = typeof body.summary === 'string' ? body.summary.trim() : '';
  const category = body.category as KnowledgeCategory;

  if (!title || !referenceCode || !summary || !VALID_KNOWLEDGE_CATEGORIES.has(category)) {
    return NextResponse.json(
      { error: 'title, referenceCode, summary and valid category are required' },
      { status: 400 }
    );
  }

  const entry = await createKnowledgeEntry({ title, category, referenceCode, summary });
  return NextResponse.json({ entry }, { status: 201 });
}

export async function DELETE(request: Request) {
  const authError = await requireAdmin();
  if (authError) return authError;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'id is required' }, { status: 400 });
  }
  await deleteKnowledgeEntry(id);
  return NextResponse.json({ success: true });
}
