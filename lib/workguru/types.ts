export type WorkGuruTemplateId = 'IFC' | 'IFM' | 'MISC' | 'OS' | 'S';

export interface WorkGuruClientSummary {
    id: number;
    name: string;
}

export interface WorkGuruUserSummary {
    id: number;
    name: string;
    email?: string;
}

export interface WorkGuruWarehouseSummary {
    id: number;
    name: string;
    isDefault?: boolean;
}

export interface WorkGuruVerificationResult {
    isConfigured: boolean;
    status: 'UNCONFIGURED' | 'VERIFIED' | 'FAILED' | 'UNVERIFIED';
    message: string;
    details?: {
        groupExists?: boolean;
        existingProjectNumbers?: string[];
        matchedGroupName?: string;
    };
}

export interface WorkGuruTemplateDefinition {
    id: WorkGuruTemplateId;
    name: string;
    description: string;
    defaultTasks: string[];
    isManufacturing: boolean;
    isVerified?: boolean;
}

export interface WorkGuruTaskLine {
    name: string;
    stageKey: string;
    budgetHours: number;
    taskCostRate: number; // WorkGuru internal hourly cost rate for forecast job costing
    calculatedCost: number; // budgetHours * taskCostRate
    isQ2cCalculated: boolean;
    requiresReview: boolean;
    isVerifiedRate: boolean; // true if from WorkGuru API, false if unverified/manual
    workshopActivityLabel?: string;
    notes?: string;
}

export interface WorkGuruProductLine {
    productCode: string;
    name: string;
    description: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
    isBillable: boolean;
    type: 'SELLING_PRICE' | 'ESTIMATED_MATERIAL';
}

export interface ProposedProjectFinancials {
    sellingPrice: number; // sellPriceRounded
    estimatedMaterialCost: number; // materialCost (including 4.5% custom sheetmetal uplift)
    baseMaterialCost: number;
    sheetmetalUplift: number;
    totalLabourHours: number;
    effectiveLabourRate: number; // Q2C quote estimating rate ($/hr)
    calculatedLabourCost: number; // totalLabourHours * effectiveLabourRate
    consumablesCost: number;
    overheadCost: number;
    engineeringCost: number;
    targetMarginPct: number;
}

export interface UnallocatedLabourItem {
    id: string;
    name: string;
    partNumber?: string;
    category?: string;
    subcategory?: string;
    quantity: number;
    labourHours: number;
    totalHours: number;
}

export interface UnallocatedLabourGroup {
    totalHours: number;
    items: UnallocatedLabourItem[];
    assignedTaskName?: string;
}

export interface ProposedWorkGuruProject {
    id: string; // Unique draft project ID (boardId)
    boardId: string;
    quoteId: string;
    quoteNumber: string;
    quoteRevision: number;
    formattedQuoteNumber: string;
    projectNumber: string; // e.g. '12611-01'
    projectName: string; // e.g. 'The Greens Golf Club - Main Switchboard MSB-1'
    projectDescription: string; // Short clean description: 'Main Switchboard MSB-1'
    technicalDescriptionBullets: string[]; // Preserved technical specifications
    templateId: WorkGuruTemplateId;
    autoDetectedTemplate: WorkGuruTemplateId;
    isTemplateVerified: boolean;
    enclosureType: string | null;

    // Customer & Billing
    clientId?: number;
    clientName: string;
    billingClientId?: number;
    billingCustomerName: string;
    clientMatchStatus?: 'MATCHED' | 'SUGGESTED' | 'MANUAL' | 'UNMATCHED';

    // Project Manager & Warehouse
    projectManagerId?: number;
    projectManagerName: string;
    warehouseId?: number;
    warehouseName: string;
    warehouseWarning?: string;

    // Details & Dates
    status: string;
    customerPurchaseOrder: string;
    startDate: string; // YYYY-MM-DD
    dueDate: string; // YYYY-MM-DD

    // Tasks & Products
    tasks: WorkGuruTaskLine[];
    productLines: WorkGuruProductLine[];
    financials: ProposedProjectFinancials;
    unallocatedLabour: UnallocatedLabourGroup;

    validationWarnings: string[];
}

export interface WorkGuruSourceQuoteSummary {
    quoteId: string;
    quoteNumber: string;
    revision: number;
    clientCompany: string;
    clientName: string;
    projectRef: string;
    boardCount: number;
    totalSellingPrice: number;
    updatedAt: string;
}

export interface WorkGuruImportPreviewPayload {
    projectGroupNumber: string;
    projectGroupDescription: string;
    sourceQuotes: WorkGuruSourceQuoteSummary[];
    projects: ProposedWorkGuruProject[];
    batchTotals: {
        projectCount: number;
        totalSellingPrice: number;
        totalMaterialCost: number;
        totalLabourHours: number;
        totalLabourCost: number;
    };
    validation: {
        isValid: boolean;
        duplicateProjectNumbers: string[];
        missingFields: Array<{ projectNumber: string; fields: string[] }>;
        generalWarnings: string[];
        apiVerificationStatus: 'UNCONFIGURED' | 'VERIFIED' | 'FAILED' | 'UNVERIFIED';
        apiVerificationMessage: string;
    };
    metadata: {
        isWorkGuruConnected: boolean;
        warehouses: WorkGuruWarehouseSummary[];
        defaultWarehouse?: WorkGuruWarehouseSummary;
    };
}
