import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { Board, Item } from '@prisma/client';
import { generateRevisionNumber } from '@/lib/quote-numbering';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { logAction } from '@/lib/audit';
import { getOrCreateDefaultAdminUser } from '@/lib/user-utils';
import { prepareBoardCloneData } from '@/lib/board-service';
import { upsertPipedriveOrganization, upsertPipedrivePerson } from '@/lib/pipedrive-sync-utils';
import { getGlobalSettings, getEffectiveSettingsForQuote, ensureQuoteSnapshot } from '@/lib/settings-service';
import { getResolvedUserId } from '@/lib/user-utils';
import { calculateQuoteTotalsServerSide } from '@/lib/pricing-service';
import { normalizeProjectName } from '@/lib/project-utils';

export async function POST(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const body = await request.json().catch(() => ({}));
        const {
            clientName: overrideClientName,
            clientCompany: overrideClientCompany,
            projectName: overrideProjectName,
            pipedrivePersonId,
            pipedriveOrgId
        } = body;

        // Fetch the original quote with all boards and items
        const originalQuote = await prisma.quote.findUnique({
            where: { id },
            include: {
                boards: {
                    include: {
                        items: true,
                    }
                }
            }
        });

        if (!originalQuote) {
            return NextResponse.json({ error: 'Quote not found' }, { status: 404 });
        }

        // Handle Pipedrive Upserts before transaction if IDs provided
        let linkedClientId = originalQuote.clientId;
        let linkedContactId = originalQuote.contactId;

        if (pipedriveOrgId) {
            const client = await upsertPipedriveOrganization(pipedriveOrgId);
            if (client) linkedClientId = client.id;
        }

        if (pipedrivePersonId) {
            const contact = await upsertPipedrivePerson(pipedrivePersonId, linkedClientId);
            if (contact) linkedContactId = contact.id;
        }

        // --- 1. PRE-TRANSACTION: Resolve User & Session ---
        // Moving this OUTSIDE the transaction prevents timeouts and transaction-lifecycle conflicts.
        const session = await getServerSession(authOptions);
        const resolvedUserId = await getResolvedUserId(session);

        // --- 2. PROJECT LINKAGE LOGIC ---
        // Determine if we should link to an existing project or create a new one.
        let targetProjectId = null;
        let linkedToExistingProject = false;

        const finalProjectName = overrideProjectName || originalQuote.projectRef || 'Unnamed Project';
        const normalizedTargetName = normalizeProjectName(finalProjectName);

        if (linkedClientId) {
            // Find all projects for this client
            const candidateProjects = await prisma.project.findMany({
                where: { clientId: linkedClientId },
                orderBy: { updatedAt: 'desc' }
            });

            // Find first match using normalization
            const match = candidateProjects.find(p => normalizeProjectName(p.projectName) === normalizedTargetName);

            if (match) {
                targetProjectId = match.id;
                linkedToExistingProject = true;
            }
        }

        // Fallback: If no match found, create a NEW project
        if (!targetProjectId) {
            const newProject = await prisma.project.create({
                data: {
                    projectName: finalProjectName,
                    clientId: linkedClientId,
                    contactId: linkedContactId,
                    clientName: overrideClientName || originalQuote.clientName,
                    companyName: overrideClientCompany || originalQuote.clientCompany,
                    projectStatus: 'Budget',
                    projectDescription: originalQuote.description
                }
            });
            targetProjectId = newProject.id;
        }

        const newQuote = await prisma.$transaction(async (tx) => {
            // DUPLICATE RULE: Keep quote number EXACTLY the same
            const newFullQuoteNumber = originalQuote.quoteNumber;

            // To satisfy unique constraint @@unique([quoteNumber, revision]), 
            // find the next integer revision for this EXACT string.
            const maxRevisionResult = await tx.quote.aggregate({
                where: {
                    quoteNumber: newFullQuoteNumber
                },
                _max: { revision: true }
            });
            const newRevision = (maxRevisionResult._max.revision ?? 0) + 1;

            // Generate a fresh ID to use as the revisionGroupId (standalone root)
            const crypto = require('crypto');
            const newId = crypto.randomUUID();

            // Create the new quote as a fully independent record
            return await (tx.quote as any).create({
                data: {
                    id: newId,
                    quoteNumber: newFullQuoteNumber,
                    revision: newRevision,
                    revisionGroupId: newId, // It is its own group root
                    clientName: overrideClientName || originalQuote.clientName,
                    clientCompany: overrideClientCompany || originalQuote.clientCompany,
                    clientId: linkedClientId,
                    contactId: linkedContactId,
                    projectId: targetProjectId,
                    projectRef: finalProjectName,
                    description: originalQuote.description,
                    status: 'DRAFT',
                    settingsSnapshot: originalQuote.settingsSnapshot,
                    globalDiscount: originalQuote.globalDiscount,
                    globalContingency: originalQuote.globalContingency,
                    gridInternalNotes: originalQuote.gridInternalNotes,

                    // Copy Financial Overrides
                    overrideLabourRate: originalQuote.overrideLabourRate,
                    overrideOverheadPct: originalQuote.overrideOverheadPct,
                    overrideEngineeringPct: originalQuote.overrideEngineeringPct,
                    overrideTargetMarginPct: originalQuote.overrideTargetMarginPct,
                    overrideConsumablesPct: originalQuote.overrideConsumablesPct,
                    overrideGstPct: originalQuote.overrideGstPct,
                    overrideRoundingIncrement: originalQuote.overrideRoundingIncrement,
                    overrideCopperPricePerKg: originalQuote.overrideCopperPricePerKg,

                    // Ownership (already resolved outside)
                    createdBy: resolvedUserId,
                    lastModifiedBy: resolvedUserId,

                    boards: {
                        create: originalQuote.boards.map((board: Board & { items: Item[] }) => {
                            const clonedBoardData = prepareBoardCloneData(board);
                            return {
                                ...clonedBoardData,
                                items: {
                                    create: board.items.map((item: Item) => ({
                                        category: item.category,
                                        subcategory: item.subcategory,
                                        name: item.name,
                                        description: item.description,
                                        quantity: item.quantity,
                                        unitPrice: item.unitPrice,
                                        labourHours: item.labourHours,
                                        cost: item.cost,
                                        notes: item.notes,
                                        isDefault: item.isDefault,
                                        order: item.order,
                                        isSheetmetal: item.isSheetmetal,
                                        isSystemManaged: item.isSystemManaged,
                                        systemTag: item.systemTag,
                                        partNumber: item.partNumber,
                                        productFrame: item.productFrame,
                                        mccbVariant: item.mccbVariant,
                                        systemRuleType: item.systemRuleType,
                                        manualQuantity: item.manualQuantity,
                                        requiredQty: item.requiredQty,
                                        dependencySources: item.dependencySources ?? undefined,
                                        autoAdded: item.autoAdded,
                                        isIncluded: item.isIncluded,
                                        mergeable: item.mergeable
                                    }))
                                }
                            };
                        })
                    }
                },
                include: {
                    boards: {
                        include: { items: true }
                    }
                }
            });
        });

        // 1. Ensure Snapshot is frozen
        await ensureQuoteSnapshot(newQuote.id);

        // 2. Perform a fresh calculation with frozen settings using the definitive source of truth
        const { grandTotals } = await calculateQuoteTotalsServerSide(newQuote);

        // --- 3. Final Update ---
        // Update with calculated totals (Note: only persist fields that exist in Quote model)
        const finalizedQuote = await (prisma.quote as any).update({
            where: { id: newQuote.id },
            data: {
                lastModifiedBy: resolvedUserId,
                // totals are NOT persisted in Quote table, only calculation results returned to UI
            },
            include: {
                modifier: { select: { name: true } },
                creator: { select: { name: true } }
            }
        });

        await logAction(resolvedUserId, 'DUPLICATE_QUOTE', 'QUOTE', finalizedQuote.id, {
            originalId: id,
            newQuoteNumber: finalizedQuote.quoteNumber
        });

        // Add calculated totals to the JSON response (Frontend expects them)
        return NextResponse.json({
            ...finalizedQuote,
            totalExGST: grandTotals.sellPriceRounded,
            totalIncGST: grandTotals.finalSellPrice,
            gstAmount: grandTotals.gst,
            linkedToExistingProject,
            projectName: finalProjectName,
            // Legacy support
            total: grandTotals.sellPriceRounded,
            totalIncGst: grandTotals.finalSellPrice
        });
    } catch (error: any) {
        console.error('Failed to duplicate quote:', error);
        return NextResponse.json({
            error: 'Failed to duplicate quote',
            details: error.message,
            success: false
        }, { status: 500 });
    }
}
