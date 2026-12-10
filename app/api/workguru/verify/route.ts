import { NextResponse } from 'next/server';
import { workGuruReadClient } from '@/lib/workguru/workguru-client';

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const { projectGroupNumber = '', projectNumbers = [] } = body;

        const result = await workGuruReadClient.verifyImportBatch(
            projectGroupNumber,
            Array.isArray(projectNumbers) ? projectNumbers : []
        );

        return NextResponse.json({
            success: true,
            verification: result
        });
    } catch (error) {
        console.error('[API /api/workguru/verify] Verification error:', error);
        return NextResponse.json({
            success: true,
            verification: {
                isConfigured: false,
                status: 'UNVERIFIED',
                message: error instanceof Error ? error.message : 'Error checking WorkGuru API'
            }
        });
    }
}
