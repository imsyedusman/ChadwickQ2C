import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import { readFile } from 'fs/promises';
import { resolve, sep } from 'path';
import { existsSync } from 'fs';
import { DocxGenerator } from '@/lib/docx-generator';
import { calculateQuoteTotalsServerSide } from '@/lib/pricing-service';
import { getGlobalSettings } from '@/lib/settings-service';

export async function GET(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;

        // Fetch the quote with all boards and items
        const quote = await prisma.quote.findUnique({
            where: { id },
            include: {
                boards: {
                    include: {
                        items: true,
                    }
                },
                creator: true
            }
        });

        if (!quote) {
            return NextResponse.json({ error: 'Quote not found' }, { status: 404 });
        }

        // Fetch settings (fallback to default settings if global row not yet seeded)
        const settings = await getGlobalSettings();

        // Fetch default template
        let templatePath = '';
        try {
            const templates = await prisma.template.findMany({
                where: { isDefault: true }
            });
            if (templates.length > 0 && templates[0].filename) {
                templatePath = `/templates/${templates[0].filename}`;
            }
        } catch (e) {
            console.warn("Failed to fetch default template", e);
        }

        if (!templatePath) {
            // Fallback to absolute standard system default
            templatePath = '/templates/Estimating Standard Tender Template (2026).docx';
        }

        // 3. Calculate Totals using the definitive source of truth
        const { grandTotals: pricingGrandTotals, boardTotals, effectiveSettings } = await calculateQuoteTotalsServerSide(quote);

        console.log("=== EXPORT DEBUG ===");
        console.log("Effective Settings:", JSON.stringify(effectiveSettings, null, 2));

        // Map to format expected by ExportService
        const boardTotalsMap = Object.entries(boardTotals).map(([boardId, totals]) => ({
            boardId,
            sellPriceRounded: totals.sellPriceRounded
        }));

        const grandTotals = {
            ...pricingGrandTotals,
            gst: pricingGrandTotals.gst,
            finalSellPrice: pricingGrandTotals.finalSellPrice
        };

        const quoteData = {
            quoteNumber: quote.quoteNumber,
            clientName: quote.clientName || '',
            clientCompany: quote.clientCompany || '',
            projectRef: quote.projectRef || '',
            description: quote.description || '',
            boards: quote.boards.map((board: any) => ({
                ...board,
                totalSellPrice: boardTotals[board.id]?.sellPriceRounded ?? 0,
            })),
            totals: {
                sellPrice: grandTotals.sellPriceRounded
            },
            creator: quote.creator,
        };

        // Load template from public/templates (with safe fallback to tracked default templates)
        const templatesDir = resolve(process.cwd(), 'public', 'templates');
        const requestedFilename = templatePath.split('/').pop() || 'Estimating Standard Tender Template (2026).docx';
        const candidatePaths = [
            resolve(templatesDir, requestedFilename),
            resolve(templatesDir, 'Estimating Standard Tender Template (2026).docx'),
            resolve(process.cwd(), 'templates', 'tender-default.docx'),
        ];

        const resolvedTemplatePath = candidatePaths.find((candidate) => {
            const insideAllowed =
                candidate.startsWith(templatesDir + sep) ||
                candidate === resolve(process.cwd(), 'templates', 'tender-default.docx');
            return insideAllowed && existsSync(candidate);
        });

        if (!resolvedTemplatePath) {
            return NextResponse.json({ error: 'Template file not found' }, { status: 404 });
        }

        const templateBuffer = await readFile(resolvedTemplatePath);
        const zip = new PizZip(templateBuffer);
        const doc = new Docxtemplater(zip, { paragraphLoop: true, linebreaks: true });
        doc.render(DocxGenerator.prepareData(quoteData as any, effectiveSettings));

        const outputBuffer = doc.getZip().generate({ type: 'nodebuffer' });
        const safeNum = (quote.quoteNumber || 'Draft').replace(/[^a-zA-Z0-9-_]/g, '_');

        return new NextResponse(outputBuffer as any, {
            status: 200,
            headers: {
                'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'Content-Disposition': `attachment; filename="Quote_${safeNum}.docx"`,
            },
        });
    } catch (error) {
        console.error('Failed to export quote:', error);
        return NextResponse.json({ error: 'Failed to export quote' }, { status: 500 });
    }
}
