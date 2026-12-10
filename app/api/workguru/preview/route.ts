import { NextResponse } from 'next/server';
import { buildWorkGuruImportPreview } from '@/lib/workguru/preview-service';

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const { quoteIds, projectGroupNumber, projectGroupDescription, projectOverrides } = body;

        if (!quoteIds || !Array.isArray(quoteIds) || quoteIds.length === 0) {
            return NextResponse.json(
                { error: 'quoteIds must be a non-empty array of quote IDs' },
                { status: 400 }
            );
        }

        const previewPayload = await buildWorkGuruImportPreview({
            quoteIds,
            projectGroupNumber: projectGroupNumber || '',
            projectGroupDescription: projectGroupDescription || '',
            projectOverrides: projectOverrides || {}
        });

        return NextResponse.json({
            success: true,
            preview: previewPayload
        });
    } catch (error) {
        console.error('[API /api/workguru/preview] Error generating preview:', error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : 'Failed to generate WorkGuru import preview' },
            { status: 500 }
        );
    }
}
