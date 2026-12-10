import { WorkGuruTemplateDefinition, WorkGuruTemplateId } from './types';
import { WORKSHOP_ACTIVITIES } from '@/lib/items/workshop-categorization';

export const WORKGURU_TEMPLATES: Record<WorkGuruTemplateId, WorkGuruTemplateDefinition> = {
    IFC: {
        id: 'IFC',
        name: 'In Factory Custom (IFC)',
        description: 'Standard custom welded sheetmetal switchboard assembly',
        isManufacturing: true,
        defaultTasks: [
            '00 - Quote/Project setup',
            '01 - Design / Drafting',
            '02 - Hand-Over meeting Eng 2 Prod',
            '03 - Purchasing',
            '04 - Frame Assembling',
            '05 - Switchgear & Component Mounting',
            '06 - Busbar Assembling',
            '07 - Wiring',
            '08 - Fixing Labels',
            '09 - Inspection & Testing',
            '10 - Packaging and Freight',
            '11 - Onsite works',
            '12 - Rectifications ITP defects & Modifications Works (CAR)',
            'Overtime 1.5x',
            'Overtime 2x',
            'Employee Reimbursement'
        ]
    },
    IFM: {
        id: 'IFM',
        name: 'In Factory Modular (IFM)',
        description: 'Cubic modular switchboard assembly and busbar installation',
        isManufacturing: true,
        defaultTasks: [
            '00 - Quote/Project setup',
            '01 - Design / Drafting',
            '02 - Hand-Over meeting Eng 2 Prod',
            '03 - Purchasing',
            '04 - Frame Assembling',
            '05 - Switchgear & Component Mounting',
            '06 - Busbar Assembling',
            '07 - Wiring',
            '08 - Fixing Labels',
            '09 - Inspection & Testing',
            '10 - Packaging and Freight',
            '11 - Onsite works',
            '12 - Rectifications ITP defects & Modifications Works (CAR)',
            'Overtime 1.5x',
            'Overtime 2x',
            'Employee Reimbursement'
        ]
    },
    MISC: {
        id: 'MISC',
        name: 'Miscellaneous (MISC)',
        description: 'Supply only, loose equipment, accessories, and modifications',
        isManufacturing: false,
        defaultTasks: [
            '00 - Quote/Project setup',
            '03 - Purchasing',
            '05 - Switchgear & Component Mounting',
            '10 - Packaging and Freight'
        ]
    },
    OS: {
        id: 'OS',
        name: 'Outsourced (OS)',
        description: 'External subcontractor manufacture or specialized assembly',
        isManufacturing: false,
        defaultTasks: [
            '00 - Quote/Project setup',
            '03 - Purchasing',
            '09 - Inspection & Testing',
            '10 - Packaging and Freight'
        ]
    },
    S: {
        id: 'S',
        name: 'Site Works (S)',
        description: 'Onsite modification, testing, delivery, or shipping split reconnection',
        isManufacturing: false,
        defaultTasks: [
            '00 - Quote/Project setup',
            '09 - Inspection & Testing',
            '11 - Onsite works'
        ]
    }
};

/**
 * Maps confidently identified Q2C workshop activities to standard WorkGuru task names.
 * Note: Unallocated "Other" labour is NOT mapped here; it is captured separately so the user can review and assign it.
 */
export const WORKSHOP_ACTIVITY_TO_WORKGURU_TASK: Record<string, { taskName: string; stageKey: string }> = {
    [WORKSHOP_ACTIVITIES.FRAME_ASSEMBLING]: {
        taskName: '04 - Frame Assembling',
        stageKey: 'frameAssembly'
    },
    [WORKSHOP_ACTIVITIES.SWITCHGEAR_MOUNTING]: {
        taskName: '05 - Switchgear & Component Mounting',
        stageKey: 'switchgearMount'
    },
    [WORKSHOP_ACTIVITIES.BUSBAR_ASSEMBLING]: {
        taskName: '06 - Busbar Assembling',
        stageKey: 'busbar'
    },
    [WORKSHOP_ACTIVITIES.WIRING]: {
        taskName: '07 - Wiring',
        stageKey: 'wiring'
    },
    [WORKSHOP_ACTIVITIES.FIXING_LABELS]: {
        taskName: '08 - Fixing Labels',
        stageKey: 'labels'
    },
    [WORKSHOP_ACTIVITIES.INSPECTION_TESTING]: {
        taskName: '09 - Inspection & Testing',
        stageKey: 'testing'
    },
    [WORKSHOP_ACTIVITIES.PACKAGING_FREIGHT]: {
        taskName: '10 - Packaging and Freight',
        stageKey: 'packagingFreight'
    },
    [WORKSHOP_ACTIVITIES.ONSITE_WORKS]: {
        taskName: '11 - Onsite works',
        stageKey: 'onsiteWorks'
    }
};

/**
 * Non-calculated WorkGuru template tasks that Q2C estimating does not compute hours for.
 * These are retained with 0 hours and flagged for review.
 */
export const NON_CALCULATED_WORKGURU_TASKS: Record<string, { stageKey: string; note: string }> = {
    '00 - Quote/Project setup': {
        stageKey: 'projectSetup',
        note: 'Project setup and administration (not calculated in Q2C)'
    },
    '01 - Design / Drafting': {
        stageKey: 'drafting',
        note: 'CAD drafting and shop drawings (not calculated in Q2C)'
    },
    '02 - Hand-Over meeting Eng 2 Prod': {
        stageKey: 'handover',
        note: 'Internal engineering to production handover meeting'
    },
    '03 - Purchasing': {
        stageKey: 'purchasing',
        note: 'Procurement and supplier coordination'
    },
    '12 - Rectifications ITP defects & Modifications Works (CAR)': {
        stageKey: 'rectifications',
        note: 'ITP inspection defect remediation contingency'
    },
    'Overtime 1.5x': {
        stageKey: 'overtime15',
        note: 'Overtime 1.5x allowance'
    },
    'Overtime 2x': {
        stageKey: 'overtime20',
        note: 'Overtime 2.0x allowance'
    },
    'Employee Reimbursement': {
        stageKey: 'reimbursement',
        note: 'Employee expenses and allowances'
    }
};
