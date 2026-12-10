/**
 * WorkGuru Bulk Project Importer - Preview Service (Phase 1 Refinement)
 * 
 * Reconciles Q2C quotes, boards, and server pricing with WorkGuru templates,
 * workshop tasks, customer lookups, and financial metrics.
 * Strictly read-only: no project mutations in WorkGuru or Q2C.
 */
import prisma from '@/lib/prisma';
import { calculateQuoteTotalsServerSide } from '@/lib/pricing-service';
import { resolveWorkshopActivity, WORKSHOP_ACTIVITIES } from '@/lib/items/workshop-categorization';
import { generateDescriptionBullets, syncDescriptionWithDraft, BoardLike } from '@/lib/description-logic';
import { formatQuoteNumber } from '@/lib/utils';
import { 
    WorkGuruImportPreviewPayload, 
    ProposedWorkGuruProject, 
    WorkGuruTemplateId, 
    WorkGuruTaskLine, 
    WorkGuruProductLine,
    WorkGuruSourceQuoteSummary,
    WorkGuruClientSummary,
    WorkGuruWarehouseSummary,
    UnallocatedLabourItem,
    UnallocatedLabourGroup
} from './types';
import { 
    WORKGURU_TEMPLATES, 
    WORKSHOP_ACTIVITY_TO_WORKGURU_TASK, 
    NON_CALCULATED_WORKGURU_TASKS 
} from './template-definitions';
import { workGuruReadClient } from './workguru-client';

export interface GeneratePreviewOptions {
    quoteIds: string[];
    projectGroupNumber?: string;
    projectGroupDescription?: string;
    projectOverrides?: Record<string, Partial<ProposedWorkGuruProject>>;
}

/**
 * Deterministically determines the WorkGuru project template from board config and items.
 */
export function detectWorkGuruTemplate(board: any): WorkGuruTemplateId {
    let config: any = {};
    if (board.config) {
        try {
            config = typeof board.config === 'string' ? JSON.parse(board.config) : board.config;
        } catch (e) {
            // ignore
        }
    }

    const enclosureType = config?.enclosureType?.trim();

    if (enclosureType === 'Custom') {
        return 'IFC';
    }
    if (enclosureType === 'Cubic') {
        return 'IFM';
    }

    // Check if items are purely site works
    const items = board.items || [];
    const hasOnlySiteWorks = items.length > 0 && items.every((i: any) => {
        const act = resolveWorkshopActivity(i);
        return act === WORKSHOP_ACTIVITIES.ONSITE_WORKS;
    });

    if (hasOnlySiteWorks || (board.name && board.name.toLowerCase().includes('site work'))) {
        return 'S';
    }

    // Default fallback
    return 'MISC';
}

/**
 * Builds the complete WorkGuru bulk project preview payload.
 */
export async function buildWorkGuruImportPreview(options: GeneratePreviewOptions): Promise<WorkGuruImportPreviewPayload> {
    const { quoteIds, projectGroupNumber = '', projectGroupDescription = '', projectOverrides = {} } = options;

    if (!quoteIds || quoteIds.length === 0) {
        throw new Error('At least one quote ID must be provided to generate a WorkGuru preview.');
    }

    // 1. Fetch all requested quotes with relations
    const quotes = await prisma.quote.findMany({
        where: { id: { in: quoteIds } },
        include: {
            client: true,
            contact: true,
            project: true,
            creator: true,
            boards: {
                orderBy: { order: 'asc' },
                include: {
                    items: {
                        orderBy: { order: 'asc' }
                    }
                }
            }
        }
    });

    if (quotes.length === 0) {
        throw new Error('None of the specified quotes could be found.');
    }

    // Maintain requested quote order
    const orderedQuotes = quoteIds
        .map(id => quotes.find(q => q.id === id))
        .filter((q): q is typeof quotes[0] => Boolean(q));

    // 2. Query WorkGuru read-only metadata if configured
    let isWorkGuruConnected = false;
    let wgClients: WorkGuruClientSummary[] = [];
    let wgWarehouses: WorkGuruWarehouseSummary[] = [];

    if (workGuruReadClient.isConfigured()) {
        try {
            const [clientsRes, warehousesRes] = await Promise.all([
                workGuruReadClient.getClients(),
                workGuruReadClient.getWarehouses()
            ]);
            wgClients = clientsRes;
            wgWarehouses = warehousesRes;
            isWorkGuruConnected = true;
        } catch (err) {
            console.warn('[Preview Service] WorkGuru metadata query failed:', err);
        }
    }

    const smithfieldWarehouse = wgWarehouses.find(
        w => w.name.trim().toLowerCase() === 'smithfield'
    );

    const proposedProjects: ProposedWorkGuruProject[] = [];
    const sourceQuoteSummaries: WorkGuruSourceQuoteSummary[] = [];
    const generalWarnings: string[] = [];

    let globalProjectIndex = 1;

    // 3. Process each quote
    for (const quote of orderedQuotes) {
        // Run server-side pricing engine for authoritative figures
        const serverPricing = await calculateQuoteTotalsServerSide(quote);
        const { boardTotals, grandTotals, effectiveSettings } = serverPricing;

        sourceQuoteSummaries.push({
            quoteId: quote.id,
            quoteNumber: quote.quoteNumber,
            revision: quote.revision,
            clientCompany: quote.clientCompany || quote.client?.name || 'Unknown Company',
            clientName: quote.clientName || quote.contact?.name || 'Unknown Contact',
            projectRef: quote.projectRef || quote.project?.projectName || 'Untitled Project',
            boardCount: quote.boards.length,
            totalSellingPrice: grandTotals.sellPriceRounded,
            updatedAt: quote.updatedAt.toISOString()
        });

        // Skip quotes with zero boards and explain why
        if (quote.boards.length === 0) {
            generalWarnings.push(
                `Quote ${formatQuoteNumber(quote.quoteNumber, quote.revision)} has 0 switchboards and was skipped. Quotes must contain at least 1 switchboard to generate WorkGuru projects.`
            );
            continue;
        }

        const activeLabourRate = effectiveSettings.labourRate || 100;

        // Auto-match WorkGuru client if connected
        const quoteClientName = (quote.clientCompany || quote.client?.name || '').trim();
        let autoMatchedClient: WorkGuruClientSummary | undefined = undefined;
        let clientMatchStatus: 'MATCHED' | 'SUGGESTED' | 'MANUAL' | 'UNMATCHED' = 'UNMATCHED';

        if (quoteClientName && wgClients.length > 0) {
            const exact = wgClients.find(c => c.name.toLowerCase() === quoteClientName.toLowerCase());
            if (exact) {
                autoMatchedClient = exact;
                clientMatchStatus = 'MATCHED';
            } else {
                const candidates = wgClients.filter(c => 
                    c.name.toLowerCase().includes(quoteClientName.toLowerCase()) ||
                    quoteClientName.toLowerCase().includes(c.name.toLowerCase())
                );
                if (candidates.length === 1) {
                    autoMatchedClient = candidates[0];
                    clientMatchStatus = 'SUGGESTED';
                }
            }
        }

        // 4. Process each board under this quote
        for (const board of quote.boards) {
            const totals = boardTotals[board.id] || {
                baseMaterialCost: 0,
                materialCost: 0,
                sheetmetalUplift: 0,
                labourHours: 0,
                labourCost: 0,
                consumablesCost: 0,
                overheadAmount: 0,
                engineeringCost: 0,
                sellPrice: 0,
                sellPriceRounded: 0,
                targetMarginPct: effectiveSettings.targetMarginPct || 0.18
            };

            // Detect template
            const autoDetectedTemplate = detectWorkGuruTemplate(board);
            const userOverride = projectOverrides[board.id] || {};
            const templateId = (userOverride.templateId || autoDetectedTemplate) as WorkGuruTemplateId;
            const templateDef = WORKGURU_TEMPLATES[templateId] || WORKGURU_TEMPLATES.IFC;

            // Sequential project numbering (e.g. 12611-01)
            const defaultSuffix = String(globalProjectIndex).padStart(2, '0');
            const defaultProjectNumber = projectGroupNumber.trim()
                ? `${projectGroupNumber.trim()}-${defaultSuffix}`
                : `PRJ-${defaultSuffix}`;

            const finalProjectNumber = (userOverride.projectNumber !== undefined && userOverride.projectNumber.trim() !== '')
                ? userOverride.projectNumber.trim()
                : defaultProjectNumber;

            // Clean board titles
            const cleanType = (board.type || 'Switchboard').replace(/\s*\(.*?\)\s*/g, ' ').trim();
            const shortBoardTitle = `${cleanType} ${board.name}`.trim();
            
            // Sensible draft Project Name (e.g. "The Greens Golf Club - Main Switchboard MSB-1")
            const projectContext = (quote.projectRef || quote.clientCompany || quote.client?.name || '').trim();
            const defaultProjectName = projectContext
                ? `${projectContext} - ${shortBoardTitle}`
                : shortBoardTitle;
            const finalProjectName = userOverride.projectName || defaultProjectName;

            // Sensible draft Project Description (e.g. "Main Switchboard MSB-1")
            const defaultProjectDescription = shortBoardTitle;
            const finalProjectDescription = userOverride.projectDescription !== undefined
                ? userOverride.projectDescription
                : defaultProjectDescription;

            // Preserved technical bullet points
            let descriptionBullets: string[] = [];
            const optionsJson = (board.descriptionOptions as any) || {};
            const draft = optionsJson.draft as { id?: string; text: string; isManual?: boolean }[] | undefined;
            const editedIds = new Set(optionsJson.editedIds || []);

            const boardLike: BoardLike = {
                name: board.name,
                type: board.type,
                config: board.config,
                description: board.description,
                items: (board.items || []).map(i => ({
                    name: i.name,
                    category: i.category,
                    subcategory: i.subcategory,
                    quantity: Number(i.quantity) || 0
                }))
            };

            if (draft && draft.length > 0) {
                const latestSystem = generateDescriptionBullets(boardLike);
                descriptionBullets = syncDescriptionWithDraft(latestSystem, draft, editedIds as Set<string>).map(b => b.text);
            } else {
                descriptionBullets = generateDescriptionBullets(boardLike).map(b => b.text);
            }

            // 5. Workshop Activities & Unallocated Labour
            const workshopHoursMap: Record<string, number> = {};
            const unallocatedItems: UnallocatedLabourItem[] = [];
            let unallocatedTotalHours = 0;

            (board.items || []).forEach(item => {
                if (item.subcategory === 'Price Adjustment') return;
                const qty = Number(item.quantity) || 0;
                const itemLabourHours = Number(item.labourHours) || 0;
                const totalItemHours = Number((qty * itemLabourHours).toFixed(2));
                if (totalItemHours <= 0) return;

                const activity = resolveWorkshopActivity(item);

                // Confidently mapped workshop activity
                if (activity !== WORKSHOP_ACTIVITIES.OTHER && WORKSHOP_ACTIVITY_TO_WORKGURU_TASK[activity]) {
                    workshopHoursMap[activity] = (workshopHoursMap[activity] || 0) + totalItemHours;
                } else {
                    // Genuinely unallocated "Other" labour: collect for user review and assignment
                    unallocatedTotalHours += totalItemHours;
                    unallocatedItems.push({
                        id: item.id || `${item.name}-${unallocatedItems.length}`,
                        name: item.name,
                        partNumber: item.partNumber || undefined,
                        category: item.category,
                        subcategory: item.subcategory || undefined,
                        quantity: qty,
                        labourHours: itemLabourHours,
                        totalHours: totalItemHours
                    });
                }
            });

            // Check if user assigned unallocated hours to a specific task
            const unallocatedOverride = userOverride.unallocatedLabour;
            const assignedTaskName = unallocatedOverride?.assignedTaskName;

            const unallocatedLabourGroup: UnallocatedLabourGroup = {
                totalHours: Number(unallocatedTotalHours.toFixed(2)),
                items: unallocatedItems,
                assignedTaskName
            };

            // 6. Build WorkGuru Task Lines for the selected template
            const taskMap = new Map<string, WorkGuruTaskLine>();

            // Map confident workshop activities
            for (const [activityLabel, mappedInfo] of Object.entries(WORKSHOP_ACTIVITY_TO_WORKGURU_TASK)) {
                if (templateDef.defaultTasks.includes(mappedInfo.taskName)) {
                    let activityHours = Number((workshopHoursMap[activityLabel] || 0).toFixed(2));
                    
                    // If user assigned unallocated hours to this task, add them
                    if (assignedTaskName === mappedInfo.taskName) {
                        activityHours = Number((activityHours + unallocatedLabourGroup.totalHours).toFixed(2));
                    }

                    const existing = taskMap.get(mappedInfo.taskName);
                    if (existing) {
                        existing.budgetHours = Number((existing.budgetHours + activityHours).toFixed(2));
                        existing.calculatedCost = Number((existing.budgetHours * existing.taskCostRate).toFixed(2));
                    } else {
                        taskMap.set(mappedInfo.taskName, {
                            name: mappedInfo.taskName,
                            stageKey: mappedInfo.stageKey,
                            budgetHours: activityHours,
                            taskCostRate: 0, // WorkGuru internal forecast cost rate (editable)
                            calculatedCost: 0,
                            isQ2cCalculated: true,
                            requiresReview: false,
                            isVerifiedRate: false,
                            workshopActivityLabel: activityLabel
                        });
                    }
                }
            }

            // Retain all non-calculated template tasks (00, 01, 02, 03, etc.)
            for (const taskName of templateDef.defaultTasks) {
                if (!taskMap.has(taskName)) {
                    const taskInfo = NON_CALCULATED_WORKGURU_TASKS[taskName];
                    let budgetHours = 0;
                    if (assignedTaskName === taskName) {
                        budgetHours = unallocatedLabourGroup.totalHours;
                    }

                    taskMap.set(taskName, {
                        name: taskName,
                        stageKey: taskInfo?.stageKey || 'customTask',
                        budgetHours,
                        taskCostRate: 0,
                        calculatedCost: 0,
                        isQ2cCalculated: false,
                        requiresReview: budgetHours === 0 && !['Overtime 1.5x', 'Overtime 2x', 'Employee Reimbursement'].includes(taskName),
                        isVerifiedRate: false,
                        notes: taskInfo?.note
                    });
                }
            }

            // Apply any task overrides from user
            if (userOverride.tasks && userOverride.tasks.length > 0) {
                userOverride.tasks.forEach(ot => {
                    const existing = taskMap.get(ot.name);
                    if (existing) {
                        existing.budgetHours = ot.budgetHours !== undefined ? ot.budgetHours : existing.budgetHours;
                        existing.taskCostRate = ot.taskCostRate !== undefined ? ot.taskCostRate : existing.taskCostRate;
                        existing.calculatedCost = Number((existing.budgetHours * existing.taskCostRate).toFixed(2));
                        existing.requiresReview = ot.requiresReview !== undefined ? ot.requiresReview : existing.requiresReview;
                        existing.isVerifiedRate = ot.isVerifiedRate !== undefined ? ot.isVerifiedRate : existing.isVerifiedRate;
                    }
                });
            }

            const taskLines = Array.from(taskMap.values()).sort((a, b) => a.name.localeCompare(b.name));

            // 7. Build Product Lines
            const productLines: WorkGuruProductLine[] = [
                {
                    productCode: 'SWITCHBOARD',
                    name: finalProjectName,
                    description: `Switchboard Selling Price - ${finalProjectName}`,
                    quantity: 1,
                    unitPrice: totals.sellPriceRounded,
                    totalPrice: totals.sellPriceRounded,
                    isBillable: true,
                    type: 'SELLING_PRICE'
                },
                {
                    productCode: 'Mat-Est',
                    name: 'Material Cost (Mat-Est)',
                    description: `Estimated Material Cost (inc sheetmetal uplift) - ${finalProjectName}`,
                    quantity: 1,
                    unitPrice: totals.materialCost,
                    totalPrice: totals.materialCost,
                    isBillable: false,
                    type: 'ESTIMATED_MATERIAL'
                }
            ];

            // 8. Client, Manager & Warehouse
            const clientName = userOverride.clientName !== undefined
                ? userOverride.clientName
                : (autoMatchedClient?.name || quoteClientName || 'Unknown Customer');

            const clientId = userOverride.clientId !== undefined
                ? userOverride.clientId
                : autoMatchedClient?.id;

            const finalClientMatchStatus = userOverride.clientName !== undefined
                ? 'MANUAL'
                : clientMatchStatus;

            const billingCustomerName = userOverride.billingCustomerName !== undefined
                ? userOverride.billingCustomerName
                : clientName;

            const billingClientId = userOverride.billingClientId !== undefined
                ? userOverride.billingClientId
                : clientId;

            const projectManagerName = userOverride.projectManagerName !== undefined
                ? userOverride.projectManagerName
                : (quote.creator?.name || 'Unassigned');

            const projectManagerId = userOverride.projectManagerId;

            // Warehouse: auto-select Smithfield
            const warehouseName = userOverride.warehouseName || (smithfieldWarehouse ? smithfieldWarehouse.name : 'Smithfield');
            const warehouseId = userOverride.warehouseId || smithfieldWarehouse?.id;
            let warehouseWarning: string | undefined = undefined;

            if (isWorkGuruConnected && !smithfieldWarehouse) {
                warehouseWarning = 'Smithfield warehouse could not be found in WorkGuru.';
            }

            const status = userOverride.status || '1.1 - Not Drawn';
            const customerPO = userOverride.customerPurchaseOrder || '';
            const startDate = userOverride.startDate || new Date().toISOString().split('T')[0];
            const dueDate = userOverride.dueDate || '';

            // 9. Validation Warnings for this project
            const validationWarnings: string[] = [];
            if (!clientName || clientName === 'Unknown Customer') {
                validationWarnings.push('Customer is not selected');
            }
            if (unallocatedLabourGroup.totalHours > 0 && !assignedTaskName) {
                validationWarnings.push(`${unallocatedLabourGroup.totalHours} hrs of unallocated labour require task assignment`);
            }
            if (totals.sellPriceRounded <= 0) {
                validationWarnings.push('Board has zero or negative selling price');
            }

            // Financial summary
            const financials = {
                sellingPrice: totals.sellPriceRounded,
                estimatedMaterialCost: totals.materialCost,
                baseMaterialCost: totals.baseMaterialCost,
                sheetmetalUplift: totals.sheetmetalUplift,
                totalLabourHours: totals.labourHours,
                effectiveLabourRate: activeLabourRate,
                calculatedLabourCost: totals.labourCost,
                consumablesCost: totals.consumablesCost,
                overheadCost: totals.overheadAmount,
                engineeringCost: totals.engineeringCost,
                targetMarginPct: effectiveSettings.targetMarginPct || 0.18
            };

            let enclosureType = null;
            if (board.config) {
                try {
                    const c = typeof board.config === 'string' ? JSON.parse(board.config) : board.config;
                    enclosureType = c.enclosureType || null;
                } catch (e) { /* ignore */ }
            }

            proposedProjects.push({
                id: board.id,
                boardId: board.id,
                quoteId: quote.id,
                quoteNumber: quote.quoteNumber,
                quoteRevision: quote.revision,
                formattedQuoteNumber: formatQuoteNumber(quote.quoteNumber, quote.revision),
                projectNumber: finalProjectNumber,
                projectName: finalProjectName,
                projectDescription: finalProjectDescription,
                technicalDescriptionBullets: descriptionBullets,
                templateId,
                autoDetectedTemplate,
                isTemplateVerified: false, // fallback definition used unless confirmed live
                enclosureType,

                clientId,
                clientName,
                billingClientId,
                billingCustomerName,
                clientMatchStatus: finalClientMatchStatus,

                projectManagerId,
                projectManagerName,
                warehouseId,
                warehouseName,
                warehouseWarning,

                status,
                customerPurchaseOrder: customerPO,
                startDate,
                dueDate,

                tasks: taskLines,
                productLines,
                financials,
                unallocatedLabour: unallocatedLabourGroup,

                validationWarnings
            });

            globalProjectIndex++;
        }
    }

    // 10. Batch Duplicate Number Check
    const numberCounts: Record<string, number> = {};
    proposedProjects.forEach(p => {
        const num = p.projectNumber.trim();
        numberCounts[num] = (numberCounts[num] || 0) + 1;
    });

    const duplicateProjectNumbers = Object.keys(numberCounts).filter(num => numberCounts[num] > 1);

    // 11. WorkGuru Remote Duplicate Verification (Read-Only)
    let apiVerificationStatus: 'UNCONFIGURED' | 'VERIFIED' | 'FAILED' | 'UNVERIFIED' = 'UNCONFIGURED';
    let apiVerificationMessage = 'WorkGuru is not connected. Duplicate check against WorkGuru is unverified.';

    if (workGuruReadClient.isConfigured() && projectGroupNumber.trim().length > 0) {
        try {
            const verifyResult = await workGuruReadClient.verifyImportBatch(
                projectGroupNumber,
                proposedProjects.map(p => p.projectNumber)
            );
            apiVerificationStatus = verifyResult.status;
            apiVerificationMessage = verifyResult.message;
        } catch (e) {
            apiVerificationStatus = 'UNVERIFIED';
            apiVerificationMessage = 'Could not verify numbers with WorkGuru API';
        }
    }

    // 12. Batch totals
    const batchTotals = {
        projectCount: proposedProjects.length,
        totalSellingPrice: proposedProjects.reduce((sum, p) => sum + p.financials.sellingPrice, 0),
        totalMaterialCost: proposedProjects.reduce((sum, p) => sum + p.financials.estimatedMaterialCost, 0),
        totalLabourHours: Number(proposedProjects.reduce((sum, p) => sum + p.financials.totalLabourHours, 0).toFixed(2)),
        totalLabourCost: proposedProjects.reduce((sum, p) => sum + p.financials.calculatedLabourCost, 0)
    };

    return {
        projectGroupNumber,
        projectGroupDescription,
        sourceQuotes: sourceQuoteSummaries,
        projects: proposedProjects,
        batchTotals,
        validation: {
            isValid: duplicateProjectNumbers.length === 0 && proposedProjects.length > 0,
            duplicateProjectNumbers,
            missingFields: proposedProjects
                .filter(p => !p.clientName || !p.projectName)
                .map(p => ({
                    projectNumber: p.projectNumber,
                    fields: [
                        ...(!p.clientName ? ['Customer'] : []),
                        ...(!p.projectName ? ['Project Name'] : [])
                    ]
                })),
            generalWarnings,
            apiVerificationStatus,
            apiVerificationMessage
        },
        metadata: {
            isWorkGuruConnected,
            warehouses: wgWarehouses,
            defaultWarehouse: smithfieldWarehouse
        }
    };
}
