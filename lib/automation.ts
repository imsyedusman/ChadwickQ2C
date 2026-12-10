import { Prisma } from '@prisma/client';
import { normalizePartNumber } from './normalization';
import prisma from './prisma';

// Accessory SKUs Configuration
// Accessory SKUs Configuration
export const ACCESSORY_MAP = {
    'NSX100-250': {
        shield: 'LV429517',
        handle: 'LV429338T'
    },
    'NSX400-630': {
        shield: 'LV432593',
        handle: 'LV432598T'
    },
    'NS630b-1600': {
        shield: '33628',
        handle: '33873'
    }
} as const;

type FrameType = keyof typeof ACCESSORY_MAP;

// Helper: Identify Accessory Type and Frame from SKU
export type AccessoryType = 'HANDLE' | 'SHIELD' | 'NONE';

export const getAccessoryType = (sku: string): AccessoryType => {
    // Handles
    if (['LV429338T', 'LV432598T', '33873'].includes(sku)) return 'HANDLE';
    // Shields
    if (['LV429517', 'LV432593', '33628'].includes(sku)) return 'SHIELD';
    return 'NONE';
};

export const getAccessoryFrame = (sku: string): FrameType | null => {
    // Reverse lookup from ACCESSORY_MAP
    for (const [frame, map] of Object.entries(ACCESSORY_MAP)) {
        if (map.handle === sku || map.shield === sku) {
            return frame as FrameType;
        }
    }
    return null;
};

// ATS Breaker Groups (Strict Match)
// ATS Breaker Groups (Strict Match)
export const ATS_BREAKER_GROUPS = {
    GROUP_1_100_250: [
        'BLV429632/29642', 'BLV429642', // Variant handling? User said "BLV429632/29642". We put exact string.
        'BLV429630/29640',
        'BLV430631/30641',
        'BLV431631/31641',
        'BLV431630/31640'
    ],
    GROUP_2_400_630: [
        'BLV432693/32694',
        'BLV432695/32696'
    ],
    GROUP_3_800_1600: [
        'NS800N ML2.0 3P/4P BTS',
        'NS1000N ML2.0 3P/4P BTS',
        'NS1250N ML2.0 3P/4P BTS',
        'NS1600N ML2.0 3P/4P BTS'
    ]
} as const;

export const ATS_ACCESSORIES = {
    LOGIC_PANEL: '29472',
    PFR: 'RM17TG00',
    BUSBAR_250: 'LV429358',
    BUSBAR_400: 'LV432620'
} as const;

export const GENERAL_CONTROL_SKUS = {
    FUSE: 'CHD-FUSE-20A-DIN',
    WIRING: 'CHD-WIRING-CONTROL'
} as const;

export const GENERAL_CONTROL_WIRING_MAP: Record<string, number> = {
    'PBELKIT4': 0,
    'CHD-FUSE-20A-DIN': 0,
    'A9C20134': 10,
    'CCT15854': 4,
    'CCT15443': 6,
    'CCT15940': 10,
    'CCT15369': 6,
    'XB4BD33': 6,
    'CHD-GC-RELAY-4P': 10,
    'RM17TG00': 6,
    'XB5AVM4': 2
    // 3P Contactors removed - handled by Additional Control Wiring Automation
};

// --- CONTACTOR 3P CONTROL WIRING AUTOMATION BLOCK ---
export const CONTROL_WIRING_CONTACTORS = [
    'LC1D25U7', 'LC1D32U7', 'LC1D40U7', 'LC1D50U7', 'LC1D65U7',
    'LC1D80U7', 'LC1D95U7', 'LC1D115U7', 'LC1D150U7',
    'LC1F115U7', 'LC1F150U7', 'LC1F185U7', 'LC1F225U7'
];

export interface SystemRuleMetadata {
    id: string;
    handler: string;
    reason: string;
    quantityExplanation: string;
}

export const SYSTEM_RULES: Record<string, SystemRuleMetadata> = {
    // MCCB Accessories
    'MCCB_ACCESSORY_SHIELD': {
        id: 'MCCB_ACCESSORY_SHIELD',
        handler: 'syncBoardAccessories',
        reason: 'Required for MCCB (Terminal Shield).',
        quantityExplanation: '2 Shields per Breaker (Line & Load).'
    },
    'MCCB_ACCESSORY_HANDLE': {
        id: 'MCCB_ACCESSORY_HANDLE',
        handler: 'syncBoardAccessories',
        reason: 'Required for MCCB (Rotary Handle).',
        quantityExplanation: '1 Handle per Breaker.'
    },

    // MCCB Trip/Base
    'MCCB_TRIP_BASE': {
        id: 'MCCB_TRIP_BASE',
        handler: 'syncMccbTripBasePairs',
        reason: 'Base unit required for the selected Trip Unit (MCCB).',
        quantityExplanation: '1 Base per Trip Unit.'
    },

    // ATS
    'ATS_LOGIC_PANEL': {
        id: 'ATS_LOGIC_PANEL',
        handler: 'applyAtsRules',
        reason: 'Required for ATS Breaker configuration.',
        quantityExplanation: '1 Logic Panel per ATS Breaker.'
    },
    'ATS_PFR': {
        id: 'ATS_PFR',
        handler: 'applyAtsRules',
        reason: 'Phase Failure Relay required for ATS.',
        quantityExplanation: '1 PFR per ATS Breaker.'
    },
    'ATS_BUSBAR': {
        id: 'ATS_BUSBAR',
        handler: 'applyAtsRules',
        reason: 'Bridging Bars required for ATS.',
        quantityExplanation: '1 Set of Bars per ATS Breaker.'
    },

    // Generic Fallback/Dynamic
    'MCB_CHASSIS_LINK': {
        id: 'MCB_CHASSIS_LINK',
        handler: 'applyPairingRules',
        reason: 'Neutral/Earth Link required for MCB Chassis.',
        quantityExplanation: 'Links provisioned based on Chassis pole capacity.'
    },

    // Digital Meter Automation
    'DIGITAL_METER_AUTOMATION': {
        id: 'DIGITAL_METER_AUTOMATION',
        handler: 'syncBoardItems',
        reason: 'Required for Digital Metering.',
        quantityExplanation: 'Scaled strictly based on the number of Digital Meters on the board.'
    },
    'POWER_METER_AUTOMATION': {
        id: 'POWER_METER_AUTOMATION',
        handler: 'syncPowerMeterDependencies',
        reason: 'Adds mandatory accessories for power meters (e.g. communication modules).',
        quantityExplanation: 'Required quantity exactly matches the sum of the parent meters on the board.'
    },
    'GENERAL_CONTROL_AUTOMATION': {
        id: 'GENERAL_CONTROL_AUTOMATION',
        handler: 'applyGeneralControlRules',
        reason: 'Adds control circuits (fuse + wiring) for identified General Control items.',
        quantityExplanation: 'Fuse qty = Total items. Wiring qty = Sum(qty * wires-per-unit).'
    },
    'CONTROL_WIRING_AUTOMATION': {
        id: 'CONTROL_WIRING_AUTOMATION',
        handler: 'applyAdditionalControlWiringRules',
        reason: 'Adds control wiring for 3P Contactors.',
        quantityExplanation: 'Wiring qty = Total Contactors * 2 wires per unit.'
    }
};

export const POWER_METER_DEPENDENCIES = {
    // Parent -> Dependency
    'TRV00121': 'LV434201',
    'LV434128': 'LV434201',
    'EM27072DMV53X2SN': 'TCD3X630150CMX',
    '48250500': '48250082',
    '48250501': '48250082'
} as const;

export class AutomationService {

    /**
     * Centralized Automation Reconciliation Pipeline
     * Orchestrates all board-level automation rules.
     * Idempotent and safe for post-duplication scenarios.
     */
    static async runBoardAutomationReconciliation(boardId: string) {
        console.log(`[Automation Pipeline] Starting reconciliation for board ${boardId}`);

        try {
            // 1. MCCB Trip/Base Pairing
            console.log(`[Automation Pipeline] 1. Syncing MCCB Trip/Base Pairs`);
            await this.syncMccbTripBasePairs(boardId);

            // 2. Pairings (e.g. MCB Chassis -> Links)
            console.log(`[Automation Pipeline] 2. Applying Generic Pairing Rules`);
            // Add other pairing rules here as they are defined
            const pairingResults = await this.applyPairingRules(boardId, 'MCB_CHASSIS_TO_NE_LINK_165A');
            if (pairingResults.warnings.length) {
                console.warn(`[Automation Pipeline] Pairing Warnings:`, pairingResults.warnings);
            }

            // 3. ATS Accessories
            console.log(`[Automation Pipeline] 3. Applying ATS Rules`);
            await this.applyAtsRules(boardId);

            // 4. MCCB Accessories (Handles/Shields)
            console.log(`[Automation Pipeline] 4. Syncing MCCB Accessories`);
            await this.syncBoardAccessories(boardId);

            // 5. General Control Automation
            console.log(`[Automation Pipeline] 5. Applying General Control Rules`);
            await this.applyGeneralControlRules(boardId);

            // 6. Additional Control Wiring Automation (3P Contactors)
            console.log(`[Automation Pipeline] 6. Applying Additional Control Wiring Rules (3P Contactors)`);
            await this.applyAdditionalControlWiringRules(boardId);

            // 7. Power Meter Dependencies
            console.log(`[Automation Pipeline] 7. Syncing Power Meter Dependencies`);
            await this.syncPowerMeterDependencies(boardId);

            console.log(`[Automation Pipeline] Reconciliation Complete for board ${boardId}`);
        } catch (error) {
            console.error(`[Automation Pipeline] FAILED for board ${boardId}:`, error);
            // We log but do not throw to avoid crashing the request if part of a larger flow?
            // Actually, for duplication, we probably want to know.
            throw error;
        }
    }

    /**
     * Syncs mandatory dependencies for Power Meters.
     */
    static async syncPowerMeterDependencies(boardId: string) {
        const SYSTEM_TAG = 'POWER_METER_DEP';

        const board = await prisma.board.findUnique({
            where: { id: boardId },
            include: { items: true }
        });
        if (!board) return;

        const allItems = board.items;
        
        // 1. Calculate required quantities
        const requirements = new Map<string, { qty: number, sources: string[] }>();

        for (const item of allItems) {
            const partNum = item.partNumber;
            if (!partNum) continue;

            const dependency = (POWER_METER_DEPENDENCIES as any)[partNum];
            if (dependency) {
                const current = requirements.get(dependency) || { qty: 0, sources: [] };
                current.qty += Number(item.quantity);
                if (!current.sources.includes(partNum)) {
                    current.sources.push(partNum);
                }
                requirements.set(dependency, current);
            }
        }

        // 2. Sync System Items (Items managed by this rule)
        const systemItems = allItems.filter(i => i.systemTag === SYSTEM_TAG);
        const processedDeps = new Set<string>();

        for (const [depPart, reqData] of requirements.entries()) {
            processedDeps.add(depPart);
            const reqQty = reqData.qty;
            const sourcesJson = JSON.stringify(reqData.sources);

            const existing = systemItems.find(i => i.partNumber === depPart);
            
            if (existing) {
                const manualQty = Number(existing.manualQuantity || 0);
                const totalQty = reqQty + manualQty;

                if (Number(existing.requiredQty) !== reqQty || Number(existing.quantity) !== totalQty || (existing.dependencySources as string) !== sourcesJson) {
                    await prisma.item.update({
                        where: { id: existing.id },
                        data: {
                            quantity: totalQty,
                            requiredQty: reqQty,
                            cost: existing.unitPrice * totalQty,
                            dependencySources: sourcesJson
                        }
                    });
                }
            } else {
                // Create New
                const catalogItem = await prisma.catalogItem.findFirst({
                    where: { partNumber: depPart }
                });

                if (catalogItem) {
                    await prisma.item.create({
                        data: {
                            boardId,
                            category: catalogItem.category || 'Switchboard',
                            subcategory: catalogItem.subcategory || 'Power Meter Accessories',
                            name: depPart,
                            partNumber: depPart,
                            description: catalogItem.description,
                            unitPrice: catalogItem.unitPrice,
                            labourHours: catalogItem.labourHours,
                            quantity: reqQty,
                            requiredQty: reqQty,
                            manualQuantity: 0,
                            dependencySources: sourcesJson,
                            cost: catalogItem.unitPrice * reqQty,
                            isSystemManaged: true,
                            autoAdded: true,
                            systemTag: SYSTEM_TAG,
                            systemRuleType: 'POWER_METER_AUTOMATION'
                        }
                    });
                }
            }
        }

        // 3. Cleanup Orphans
        for (const item of systemItems) {
            const pNum = item.partNumber;
            if (pNum && !processedDeps.has(pNum)) {
                const manualQty = Number(item.manualQuantity || 0);
                if (manualQty > 0) {
                    // Convert to manual item
                    await prisma.item.update({
                        where: { id: item.id },
                        data: {
                            quantity: manualQty,
                            requiredQty: 0,
                            cost: item.unitPrice * manualQty,
                            dependencySources: Prisma.DbNull,
                            isSystemManaged: false,
                            autoAdded: false,
                            systemTag: null,
                            systemRuleType: null
                        }
                    });
                } else {
                    await prisma.item.delete({ where: { id: item.id } });
                }
            }
        }
    }


    /**
     * Syncs MCCB accessories for a given board based on selected breakers.
     * Call this whenever an ITEM is added/updated/deleted on a board.
     * Refactored to 1:1 Dependency Model (2026-03-17)
     */
    static async syncBoardAccessories(boardId: string) {
        const SYSTEM_TAG = 'MCCB_ACCESSORIES';

        // 1. Fetch Board and Items
        const board = await prisma.board.findUnique({
            where: { id: boardId },
            include: { quote: true, items: true }
        });

        if (!board) return;

        const allItems = board.items;

        // Load Overrides from Quote Settings
        let overrides: any = {};
        if (board.quote?.settingsSnapshot) {
            try {
                const settings = JSON.parse(board.quote.settingsSnapshot);
                if (settings.mccbOverrides && settings.mccbOverrides[boardId]) {
                    overrides = settings.mccbOverrides[boardId];
                }
            } catch (e) { }
        }
        const disabledHandleFrames: string[] = overrides.disableRotaryHandleFrames || [];
        const deletedAccessories: Record<string, string[]> = overrides.deletedAccessories || {};

        // 2. Identify Breakers (Parent Items)
        const ACCESSORY_SKUS = new Set<string>(
            Object.values(ACCESSORY_MAP).flatMap(g => [g.shield, g.handle])
        );

        const breakers = allItems.filter(item =>
            !item.isSystemManaged &&
            item.productFrame &&
            item.productFrame in ACCESSORY_MAP &&
            !ACCESSORY_SKUS.has(item.name) &&
            item.subcategory !== 'MCCB Accessories'
        );

        const processedAccessoryIds = new Set<string>();

        // 3. Process each breaker
        for (const breaker of breakers) {
            const frame = breaker.productFrame as FrameType;
            const map = ACCESSORY_MAP[frame];
            const breakerQty = Number(breaker.quantity);

            const requiredAccessories = [
                { sku: map.shield, qty: breakerQty * 2, type: 'MCCB_ACCESSORY_SHIELD' as const, sub: 'MCCB Accessories' },
                { sku: map.handle, qty: breakerQty, type: 'MCCB_ACCESSORY_HANDLE' as const, sub: 'MCCB Accessories', disabled: disabledHandleFrames.includes(frame) }
            ];

            for (const req of requiredAccessories) {
                if (req.disabled) continue;

                // Check if manually deleted for THIS breaker
                const deletedForBreaker = deletedAccessories[breaker.id] || [];
                if (deletedForBreaker.includes(req.sku)) {
                    console.log(`[Automation] Skipping manually deleted accessory ${req.sku} for breaker ${breaker.id}`);
                    continue;
                }

                // Find existing accessory for THIS breaker
                const existing = allItems.find(i =>
                    (i as any).parentItemId === breaker.id &&
                    i.name === req.sku &&
                    (i as any).systemTag === SYSTEM_TAG
                );

                if (existing) {
                    processedAccessoryIds.add(existing.id);

                    // Update ONLY if parent quantity changed OR it's still system managed
                    // Update ONLY if it's still system managed
                    if (existing.isSystemManaged) {
                        const targetQty = req.qty;
                        const hasQtyChanged = Number(existing.quantity) !== targetQty;

                        if (hasQtyChanged) {
                            await prisma.item.update({
                                where: { id: existing.id },
                                data: {
                                    quantity: targetQty,
                                    cost: existing.unitPrice * targetQty
                                }
                            });
                        }
                    }
                } else {
                    // Create new linked accessory
                    const catalogItem = await prisma.catalogItem.findFirst({
                        where: { partNumber: req.sku }
                    });

                    if (catalogItem) {
                        const newItem = await prisma.item.create({
                            data: {
                                boardId,
                                category: catalogItem.category || 'Switchboard',
                                subcategory: catalogItem.subcategory || req.sub,
                                name: req.sku,
                                partNumber: req.sku,
                                description: catalogItem.description,
                                unitPrice: catalogItem.unitPrice,
                                labourHours: catalogItem.labourHours,
                                quantity: req.qty,
                                cost: catalogItem.unitPrice * req.qty,
                                isSystemManaged: true,
                                autoAdded: true,
                                isDefault: true,
                                productFrame: frame,
                                notes: 'System Managed',
                                systemTag: SYSTEM_TAG,
                                systemRuleType: req.type,
                                parentItemId: breaker.id // LINK TO PARENT
                            } as any
                        });
                        processedAccessoryIds.add(newItem.id);
                    }
                }
            }
        }

        // 4. Cleanup Orphans
        // Delete items with SYSTEM_TAG that are NOT in processedAccessoryIds 
        // AND have a parent (or should have one).
        const systemAccessories = allItems.filter(i =>
            (i as any).systemTag === SYSTEM_TAG &&
            ((i as any).isSystemManaged || (i as any).autoAdded)
        );

        for (const item of systemAccessories) {
            if (!processedAccessoryIds.has(item.id)) {
                await prisma.item.delete({ where: { id: item.id } });
            }
        }
    }

    /**
     * Helper: Derive MCCB Variant from item context (Subcategory, Category, etc.)
     * Returns keys like "B3", "F3", "N3", "H3", "630bN", "800N", "1000N", "1250N", "1600N", "SAU"
     */
    static deriveVariant(item: { category: string, subcategory: string | null, productFrame: string | null, name: string }): string | null {
        // 1. Check Subcategory/Category strings for explicit variants
        const contextString = `${item.category} ${item.subcategory || ''} ${item.name}`.toUpperCase();

        // Priority Ordered Variants
        const VARIANTS = ['B3', 'F3', 'N3', 'H3', '630BN', '800N', '1000N', '1250N', '1600N'];

        for (const v of VARIANTS) {
            // Ensure we match whole words or bounded segments to avoid false positives? 
            // Simple includes should be fine for these specific tokens given the domain.
            if (contextString.includes(v)) {
                return v === '630BN' ? '630bN' : v; // Fix casing for 630bN if needed
            }
        }

        // Special Case: SAU Chassis
        if (item.name.startsWith('SAU')) {
            return 'SAU';
        }

        return null;
    }

    /**
    * Syncs MCCB Trip Unit -> Base paring.
    * Uses MccbTripBaseRule table to determine required Base part.
    * STRICT MODE: Relies on Item.mccbVariant and Item.partNumber.
    */
    static async syncMccbTripBasePairs(boardId: string) {
        const SYSTEM_TAG = 'MCCB_TRIP_BASE';

        const board = await prisma.board.findUnique({
            where: { id: boardId },
            include: { items: true, quote: true }
        });

        if (!board) return;

        // Load deletion overrides from settingsSnapshot
        let overrides: any = {};
        if (board.quote?.settingsSnapshot) {
            try {
                const settings = JSON.parse(board.quote.settingsSnapshot);
                if (settings.mccbOverrides && settings.mccbOverrides[boardId]) {
                    overrides = settings.mccbOverrides[boardId];
                }
            } catch (e) { }
        }
        const deletedSkus: string[] = (overrides.deletedSkus || []).map((s: string) => s.toUpperCase());
        const deletedAccessories: Record<string, string[]> = overrides.deletedAccessories || {};

        const boardVariant = (board as any).mccbVariant || (board.config ? JSON.parse(board.config as string).faultRating?.includes('36kA') ? 'F3' : 'B3' : 'B3');

        const items = board.items;

        // 1. Load Rules
        const allRules = await (prisma as any).mccbTripBaseRule.findMany();
        const ruleMap = new Map<string, string>(); // Key: "TripPart::Variant" -> BasePart
        const knownTripParts = new Set<string>();

        allRules.forEach((r: any) => {
            const key = `${r.tripPartNumber}::${r.variant}`;
            ruleMap.set(key, r.basePartNumber);
            knownTripParts.add(r.tripPartNumber);
        });

        // 2. Identify Trip Units and Calculate Requirements
        const requiredBases = new Map<string, number>(); // BasePart -> Qty

        for (const item of items) {
            const partNum = (item as any).partNumber;
            let variant = (item as any).mccbVariant;

            if (!partNum) continue;

            // Is this potentially a trip unit?
            if (knownTripParts.has(partNum)) {
                if (!variant) {
                    variant = boardVariant;
                }

                const key = `${partNum}::${variant}`;
                const basePart = ruleMap.get(key);

                if (basePart) {
                    const normBase = basePart.toUpperCase();
                    const parentDeletedAccs = (deletedAccessories[item.id] || []).map((s: string) => s.toUpperCase());

                    // Respect deletion overrides
                    if (deletedSkus.includes(normBase) || parentDeletedAccs.includes(normBase)) {
                        console.log(`[MCCB Sync] Respecting user deletion for base ${basePart} on item ${item.id}`);
                        continue;
                    }

                    const current = requiredBases.get(basePart) || 0;
                    requiredBases.set(basePart, current + item.quantity.toNumber());
                } else {
                    console.warn(`[MCCB Sync] No rule found for Trip ${partNum} + Variant ${variant}`);
                }
            }
        }

        // 3. Sync System Items
        const systemItems = items.filter(i =>
            i.isSystemManaged &&
            ((i as any).systemTag === SYSTEM_TAG || i.notes?.includes('[SYS:MCCB_TRIP_BASE]'))
        );

        // A. Update/Create
        for (const [basePart, qty] of requiredBases.entries()) {
            const existing = systemItems.find(i => (i as any).partNumber === basePart);

            if (existing) {
                if (existing.quantity.toNumber() !== qty) {
                    await prisma.item.update({
                        where: { id: existing.id },
                        data: {
                            quantity: qty,
                            cost: existing.unitPrice * qty,
                            systemTag: SYSTEM_TAG,
                            systemRuleType: 'MCCB_TRIP_BASE'
                        } as any
                    });
                } else if (!(existing as any).systemTag) {
                    await prisma.item.update({
                        where: { id: existing.id },
                        data: { systemTag: SYSTEM_TAG, systemRuleType: 'MCCB_TRIP_BASE' } as any
                    });
                }
            } else {
                // Find matching trip item to set parentItemId
                const tripItem = items.find(i => {
                    const p = (i as any).partNumber;
                    if (!p) return false;
                    const v = (i as any).mccbVariant || boardVariant;
                    return ruleMap.get(`${p}::${v}`) === basePart;
                });

                const catalogItem = await (prisma as any).catalogItem.findFirst({
                    where: { partNumber: basePart }
                });

                if (catalogItem) {
                    await prisma.item.create({
                        data: {
                            boardId,
                            category: catalogItem.category,
                            subcategory: catalogItem.subcategory,
                            name: basePart,
                            partNumber: basePart,
                            description: catalogItem.description,
                            unitPrice: catalogItem.unitPrice,
                            labourHours: catalogItem.labourHours,
                            quantity: qty,
                            cost: catalogItem.unitPrice * qty,
                            isSystemManaged: true,
                            parentItemId: tripItem ? tripItem.id : null,
                            notes: `[SYS] - Do not edit`,
                            productFrame: 'MMC_BASE',
                            mccbVariant: catalogItem.mccbVariant,
                            systemTag: SYSTEM_TAG,
                            systemRuleType: 'MCCB_TRIP_BASE'
                        } as any
                    });
                } else {
                    console.error(`[MCCB Sync] Missing Catalog Item for Base ${basePart}`);
                }
            }
        }

        // B. Cleanup
        for (const item of systemItems) {
            const pNum = (item as any).partNumber;
            if (pNum && !requiredBases.has(pNum)) {
                await prisma.item.delete({ where: { id: item.id } });
            }
        }
    }

    /**
     * Applies deterministic pairing rules (e.g. MCB Chassis -> Enb Link).
     * @param boardId 
     * @param ruleType 
     * @returns { warnings: string[] }
     */
    static async applyPairingRules(boardId: string, ruleType: string): Promise<{ warnings: string[] }> {
        const warnings: string[] = [];
        const SYSTEM_TAG = 'MCB_CHASSIS_LINK';

        try {
            // 1. Fetch Rules (Safely)
            let rules: any[] = [];
            try {
                if ((prisma as any).pairingRule) {
                    rules = await (prisma as any).pairingRule.findMany({
                        where: { ruleType }
                    });
                } else {
                    console.warn(`[Automation] PairingRule table not accessible.`);
                    return { warnings: [] };
                }
            } catch (e: any) {
                console.warn(`[Automation] Failed to fetch PairingRules: ${e.message}`);
                return { warnings: [] };
            }

            if (rules.length === 0) {
                return { warnings: [] };
            }

            const ruleMap = new Map<string, string>(); // Input -> Output
            const knownInputs = new Set<string>();
            const requiredOutputs = new Set<string>();

            for (const rule of rules) {
                ruleMap.set(rule.inputPartNumber, rule.outputPartNumber);
                knownInputs.add(rule.inputPartNumber);
                requiredOutputs.add(rule.outputPartNumber);
            }

            // 2. Fetch Board Items and Scope Sources + Load Deletion Overrides
            const board = await prisma.board.findUnique({
                where: { id: boardId },
                include: { items: true, quote: true }
            });

            if (!board) return { warnings: [] };

            let overrides: any = {};
            if (board.quote?.settingsSnapshot) {
                try {
                    const settings = JSON.parse(board.quote.settingsSnapshot);
                    if (settings.mccbOverrides && settings.mccbOverrides[boardId]) {
                        overrides = settings.mccbOverrides[boardId];
                    }
                } catch (e) { }
            }
            const deletedSkus: string[] = (overrides.deletedSkus || []).map((s: string) => s.toUpperCase());

            const allItems = board.items;

            // STRICT SOURCING: Normalize partNumber for comparison
            const sourceItems = allItems.filter(i => {
                if (!i.partNumber) return false;
                const p = normalizePartNumber(i.partNumber);
                return knownInputs.has(p);
            });

            // 3. Aggregate Requirements (With Child Base Item Deduplication)
            const requirements = new Map<string, number>(); // Normalized Output Part -> TotalQty

            for (const item of sourceItems) {
                const inputNorm = normalizePartNumber(item.partNumber);
                const outputPart = ruleMap.get(inputNorm);

                if (outputPart) {
                    const outputNorm = normalizePartNumber(outputPart);

                    // DEDUPLICATION GUARD:
                    // If item is an auto-managed/child base item with a parent on the board:
                    // Check if parent item also maps to the exact same outputPart.
                    // If so, the parent item has already satisfied the pairing requirement for this assembly.
                    const parentId = (item as any).parentItemId;
                    if ((item.isSystemManaged || (item as any).autoAdded) && parentId) {
                        const parentItem = allItems.find(p => p.id === parentId);
                        if (parentItem && parentItem.partNumber) {
                            const parentInputNorm = normalizePartNumber(parentItem.partNumber);
                            const parentOutputPart = ruleMap.get(parentInputNorm);
                            if (parentOutputPart && normalizePartNumber(parentOutputPart) === outputNorm) {
                                console.log(`[Automation] Deduplication: Skipping child pairing rule for ${item.partNumber} (parent ${parentItem.partNumber} already satisfied ${outputNorm})`);
                                continue;
                            }
                        }
                    }

                    console.log(`[Automation] Rule Match: ${inputNorm} -> ${outputPart}`);

                    const current = requirements.get(outputPart) || 0;
                    requirements.set(outputPart, current + item.quantity.toNumber());
                }
            }

            // 4. Validate Requirements against Catalog and Deletion Overrides
            const requiredPartNumbers = Array.from(requirements.keys());

            let catalogItems: any[] = [];
            if (requiredPartNumbers.length > 0) {
                catalogItems = await (prisma as any).catalogItem.findMany({
                    where: {
                        partNumber: { in: requiredPartNumbers }
                    }
                });
            }

            const validRequirements = new Map<string, number>();

            for (const [part, qty] of requirements.entries()) {
                const partNorm = normalizePartNumber(part);

                // Respect user deletion override
                if (deletedSkus.includes(partNorm)) {
                    console.log(`[Automation] Respecting user deletion override for paired item ${partNorm}`);
                    continue;
                }

                const catItem = catalogItems.find((c: any) => normalizePartNumber(c.partNumber) === partNorm);

                if (!catItem) {
                    console.warn(`[Automation] Warning: Required link ${part} missing from Catalog. Item will NOT be created.`);
                    warnings.push(`Missing catalog item for required link: ${part}`);
                } else {
                    validRequirements.set(partNorm, qty);
                }
            }

            // 5. Transaction-Safe Sync
            await prisma.$transaction(async (tx) => {
                const existingSystemItems = await tx.item.findMany({
                    where: {
                        boardId,
                        systemRuleType: ruleType,
                        systemTag: SYSTEM_TAG,
                        isSystemManaged: true
                    }
                });

                // Runtime Duplicate Cleanup
                const byPart = new Map<string, any[]>();
                for (const item of existingSystemItems) {
                    const p = normalizePartNumber((item as any).partNumber);
                    if (!p) continue;
                    if (!byPart.has(p)) byPart.set(p, []);
                    byPart.get(p)?.push(item);
                }

                for (const [p, items] of byPart.entries()) {
                    if (items.length > 1) {
                        items.sort((a, b) => a.id.localeCompare(b.id));
                        const keep = items[0];
                        const remove = items.slice(1);

                        console.warn(`[Automation] Found duplicate system items for ${p} in rule ${ruleType}. Cleaning up ${remove.length} items.`);

                        await tx.item.deleteMany({
                            where: { id: { in: remove.map(i => i.id) } }
                        });

                        byPart.set(p, [keep]);
                    }
                }

                const cleanExistingItems = Array.from(byPart.values()).flat();

                // Sync Actions
                for (const [part, qty] of validRequirements.entries()) {
                    const existing = cleanExistingItems.find(i => normalizePartNumber((i as any).partNumber) === part);
                    const catItem = catalogItems.find((c: any) => normalizePartNumber(c.partNumber) === part);

                    if (!catItem) continue;

                    if (existing) {
                        if (existing.quantity.toNumber() !== qty) {
                            await tx.item.update({
                                where: { id: existing.id },
                                data: {
                                    quantity: qty,
                                    cost: existing.unitPrice * qty
                                }
                            });
                        }
                    } else {
                        await tx.item.create({
                            data: {
                                boardId,
                                category: catItem.category || 'Switchboard',
                                subcategory: catItem.subcategory || 'Neutral and Earth Links - 165A',
                                name: catItem.partNumber,
                                description: catItem.description,
                                quantity: qty,
                                unitPrice: catItem.unitPrice,
                                labourHours: catItem.labourHours,
                                cost: catItem.unitPrice * qty,
                                isSystemManaged: true,
                                systemTag: SYSTEM_TAG,
                                systemRuleType: ruleType,
                                partNumber: part,
                                productFrame: null,
                                isSheetmetal: catItem.isSheetmetal,
                                notes: 'System Managed'
                            } as any
                        });
                        console.log(`[Automation] Created ${part} (Qty ${qty}) for rule ${ruleType}`);
                    }
                }

                // Delete Orphaned Items (Items in cleanExistingItems not in validRequirements)
                for (const item of cleanExistingItems) {
                    const p = (item as any).partNumber;
                    const pNorm = p ? normalizePartNumber(p) : '';
                    if (!validRequirements.has(pNorm)) {
                        console.log(`[Automation] Removing orphaned item ${p} (Rule: ${ruleType})`);
                        await tx.item.delete({
                            where: { id: item.id }
                        });
                    }
                }
            });

            return { warnings };

        } catch (error: any) {
            console.error(`[Automation] Error applying rules for ${ruleType}:`, error);
            return { warnings: [`Automation Failed: ${error.message || 'Unknown error'}`] };
        }
    }

    /**
     * Applies ATS Accessory Rules based on strict part number matching.
     * Scoped to ATS breakers only.
     */
    static async applyAtsRules(boardId: string) {
        const SYSTEM_TAG = 'ATS_ACCESSORIES';

        // 1. Fetch Board Items
        const board = await prisma.board.findUnique({
            where: { id: boardId },
            include: { items: true, quote: true }
        });

        if (!board) return;

        const items = board.items;

        // Load Overrides from Quote Settings
        let overrides: any = {};
        if (board.quote?.settingsSnapshot) {
            try {
                const settings = JSON.parse(board.quote.settingsSnapshot);
                if (settings.mccbOverrides && settings.mccbOverrides[boardId]) {
                    overrides = settings.mccbOverrides[boardId];
                }
            } catch (e) { }
        }
        const deletedSkus: string[] = overrides.deletedSkus || [];

        // 2. Aggregate Requirements
        const requirements = new Map<string, number>();

        const addRequirement = (partNumber: string, qty: number) => {
            const current = requirements.get(partNumber) || 0;
            requirements.set(partNumber, current + qty);
        };

        for (const item of items) {
            // Strict match on Part Number
            const part = item.partNumber;
            if (!part) continue;

            const qty = item.quantity.toNumber();

            // Group 1 (100-250A)
            if (ATS_BREAKER_GROUPS.GROUP_1_100_250.includes(part as any)) {
                addRequirement(ATS_ACCESSORIES.LOGIC_PANEL, qty);
                addRequirement(ATS_ACCESSORIES.PFR, qty);
                addRequirement(ATS_ACCESSORIES.BUSBAR_250, qty);
            }
            // Group 2 (400-630A)
            else if (ATS_BREAKER_GROUPS.GROUP_2_400_630.includes(part as any)) {
                addRequirement(ATS_ACCESSORIES.LOGIC_PANEL, qty);
                addRequirement(ATS_ACCESSORIES.PFR, qty);
                addRequirement(ATS_ACCESSORIES.BUSBAR_400, qty);
            }
            // Group 3 (800-1600A)
            else if (ATS_BREAKER_GROUPS.GROUP_3_800_1600.includes(part as any)) {
                addRequirement(ATS_ACCESSORIES.LOGIC_PANEL, qty);
                addRequirement(ATS_ACCESSORIES.PFR, qty);
                // No Busbars for Group 3
            }
        }

        // 3. Sync System Items
        // Filter for items owned by THIS rule
        const systemItems = items.filter(i =>
            i.isSystemManaged &&
            (i as any).systemTag === SYSTEM_TAG
        );

        // A. Update / Create
        for (const [partNumber, qty] of requirements.entries()) {
            const existing = systemItems.find(i => (i as any).partNumber === partNumber);

            if (existing) {
                if (existing.quantity.toNumber() !== qty) {
                    await prisma.item.update({
                        where: { id: existing.id },
                        data: {
                            quantity: qty,
                            cost: existing.unitPrice * qty,
                            systemRuleType: partNumber === ATS_ACCESSORIES.LOGIC_PANEL ? 'ATS_LOGIC_PANEL' :
                                partNumber === ATS_ACCESSORIES.PFR ? 'ATS_PFR' :
                                    'ATS_BUSBAR'
                        }
                    });
                }
            } else if (!deletedSkus.includes(partNumber)) {
                // Create New
                const catalogItem = await prisma.catalogItem.findFirst({
                    where: { partNumber: partNumber }
                });

                if (catalogItem) {
                    await prisma.item.create({
                        data: {
                            boardId,
                            category: catalogItem.category,
                            subcategory: catalogItem.subcategory || 'ATS Accessories',
                            name: catalogItem.partNumber, // Use part number as name
                            partNumber: catalogItem.partNumber,
                            description: catalogItem.description,
                            unitPrice: catalogItem.unitPrice,
                            labourHours: catalogItem.labourHours,
                            quantity: qty,
                            cost: catalogItem.unitPrice * qty,
                            isSystemManaged: true,
                            systemTag: SYSTEM_TAG,
                            systemRuleType: partNumber === ATS_ACCESSORIES.LOGIC_PANEL ? 'ATS_LOGIC_PANEL' :
                                partNumber === ATS_ACCESSORIES.PFR ? 'ATS_PFR' :
                                    'ATS_BUSBAR',
                            notes: '[SYS] ATS Accessory'
                        } as any
                    });
                } else {
                    console.warn(`[ATS Automation] Missing Catalog Item for ${partNumber}`);
                }
            }
        }

        // B. Cleanup orphaned ATS accessories when ATS breakers are removed
        for (const existing of systemItems) {
            if (!requirements.has((existing as any).partNumber || '')) {
                await prisma.item.delete({ where: { id: existing.id } });
            }
        }
    }

    /**
     * Applies General Control Automation Rules.
     * Calculates required Fuse and Wiring quantities based on selectable GC items.
     * Idempotent and transaction-safe.
     */
    static async applyGeneralControlRules(boardId: string) {
        const SYSTEM_TAG = 'GENERAL_CONTROL';

        // 1. Fetch Board Items
        const board = await prisma.board.findUnique({
            where: { id: boardId },
            include: { items: true, quote: true }
        });

        if (!board) return;

        const items = board.items;

        // 2. Identify Selectable General Control Items
        // Source Group: items whose partNumber is explicitly defined in the map
        // EXCLUDE: Auto-added fuse/wiring items (by SKU)
        const selectableItems = items.filter(i =>
            i.partNumber &&
            (i.partNumber in GENERAL_CONTROL_WIRING_MAP) &&
            i.partNumber !== GENERAL_CONTROL_SKUS.FUSE &&
            i.partNumber !== GENERAL_CONTROL_SKUS.WIRING
        );

        console.log(`[GC Automation] Board ${boardId} — Found ${selectableItems.length} selectable GC items:`,
            selectableItems.map(i => `${i.partNumber}(qty=${i.quantity})`));

        // 3. Calculate Requirements
        let totalQty = 0;
        let totalWires = 0;

        for (const item of selectableItems) {
            const qty = Number(item.quantity) || 0;
            totalQty += qty;

            const wiresPerUnit = GENERAL_CONTROL_WIRING_MAP[item.partNumber || ''] ?? 0;
            totalWires += (qty * wiresPerUnit);
        }

        console.log(`[GC Automation] FuseQty=${totalQty}, WireQty=${totalWires}`);

        const requirements = new Map<string, number>();
        if (totalQty > 0) requirements.set(GENERAL_CONTROL_SKUS.FUSE, totalQty);
        if (totalWires > 0) requirements.set(GENERAL_CONTROL_SKUS.WIRING, totalWires);

        // 4. Sync System Items
        // Detect managed items STRICTLY by: systemTag match
        // DO NOT rely on SKUs like CHD-FUSE-20A-DIN as they are shared with other automations.
        const systemItems = items.filter(i =>
            i.isSystemManaged && (i as any).systemTag === SYSTEM_TAG
        );

        // Load Global Deletions
        let deletedSkus: string[] = [];
        if (board.quote?.settingsSnapshot) {
            try {
                const settings = JSON.parse(board.quote.settingsSnapshot);
                deletedSkus = settings.mccbOverrides?.[boardId]?.deletedSkus || [];
            } catch (e) { }
        }

        await prisma.$transaction(async (tx) => {
            // A. Update or Create
            for (const [partNumber, qty] of requirements.entries()) {
                const existing = systemItems.find(i => i.partNumber === partNumber);

                if (existing) {
                    // Update only if quantity changed (Idempotency)
                    if (Number(existing.quantity) !== qty) {
                        await tx.item.update({
                            where: { id: existing.id },
                            data: {
                                quantity: qty,
                                cost: Number(existing.unitPrice) * qty
                            }
                        });
                        console.log(`[GC Automation] Updated ${partNumber} to Qty ${qty}`);
                    }
                } else if (!deletedSkus.includes(partNumber)) {
                    // Create New from Catalog
                    const catalogItem = await tx.catalogItem.findFirst({
                        where: { partNumber: partNumber }
                    });

                    if (catalogItem) {
                        await tx.item.create({
                            data: {
                                boardId,
                                category: catalogItem.category || 'Switchboard',
                                subcategory: catalogItem.subcategory || 'Miscellaneous',
                                name: catalogItem.partNumber || partNumber,
                                partNumber,
                                description: catalogItem.description,
                                unitPrice: catalogItem.unitPrice,
                                labourHours: catalogItem.labourHours,
                                quantity: qty,
                                cost: Number(catalogItem.unitPrice) * qty,
                                isSystemManaged: true,
                                autoAdded: true,
                                systemTag: SYSTEM_TAG,
                                systemRuleType: 'GENERAL_CONTROL_AUTOMATION',
                                notes: 'System Managed'
                            } as any
                        });
                        console.log(`[GC Automation] Created ${partNumber} (Qty ${qty})`);
                    } else {
                        console.error(`[GC Automation] Missing Catalog Item for auto-required: ${partNumber}`);
                    }
                }
            }

            // B. Cleanup (Remove if no longer required)
            for (const item of systemItems) {
                if (!requirements.has(item.partNumber || '')) {
                    await tx.item.delete({ where: { id: item.id } });
                    console.log(`[GC Automation] Removed orphaned item ${item.partNumber}`);
                }
            }
        });
    }

    /**
     * Applies Additional Control Wiring Automation Rules.
     * Calculates required Wiring quantities based on specific 3P Contactors.
     * Isolated from General Control via 'CONTROL_WIRING' systemTag.
     */
    // --- CONTACTOR 3P CONTROL WIRING AUTOMATION BLOCK ---
    static async applyAdditionalControlWiringRules(boardId: string) {
        console.log(`[CONTROL_WIRING] Automation triggered for board: ${boardId}`);
        const SYSTEM_TAG = 'CONTROL_WIRING';
        const WIRING_SKU = GENERAL_CONTROL_SKUS.WIRING; // CHD-WIRING-CONTROL

        // 1. Fetch Board Items
        const board = await prisma.board.findUnique({
            where: { id: boardId },
            include: { items: true, quote: true }
        });

        if (!board) return;

        const items = board.items;

        // Load Overrides from Quote Settings
        let overrides: any = {};
        if (board.quote?.settingsSnapshot) {
            try {
                const settings = JSON.parse(board.quote.settingsSnapshot);
                if (settings.mccbOverrides && settings.mccbOverrides[boardId]) {
                    overrides = settings.mccbOverrides[boardId];
                }
            } catch (e) { }
        }
        const deletedSkus: string[] = overrides.deletedSkus || [];

        // 2. Identify 3P Contactors
        const contactors = items.filter(i =>
            i.partNumber && CONTROL_WIRING_CONTACTORS.includes(i.partNumber)
        );

        if (contactors.length > 0) {
            console.log(`[Control Wiring] Board ${boardId} — Found ${contactors.length} 3P contactors:`,
                contactors.map(i => `${i.partNumber}(qty=${i.quantity})`));
        }

        // 3. Calculate Requirements
        let totalWires = 0;
        for (const item of contactors) {
            const qty = Number(item.quantity) || 0;
            totalWires += (qty * 2);
        }

        console.log(`[Control Wiring] Computed totalWires=${totalWires}`);

        // 4. Sync System Items
        // Strictly scoped by systemTag: 'CONTROL_WIRING'
        const systemItems = items.filter(i =>
            i.isSystemManaged && (i as any).systemTag === SYSTEM_TAG
        );

        await prisma.$transaction(async (tx) => {
            if (totalWires > 0) {
                const existing = systemItems.find(i => i.partNumber === WIRING_SKU);

                if (existing) {
                    if (Number(existing.quantity) !== totalWires) {
                        await tx.item.update({
                            where: { id: existing.id },
                            data: {
                                quantity: totalWires,
                                cost: Number(existing.unitPrice) * totalWires
                            }
                        });
                        console.log(`[Control Wiring] Updated ${WIRING_SKU} to Qty ${totalWires}`);
                    }
                } else {
                    // Skip if manually deleted by user
                    if (deletedSkus.includes(WIRING_SKU)) {
                        console.log(`[Control Wiring] Skipping manually deleted item ${WIRING_SKU}`);
                        return; // Transaction callback
                    }

                    // Create New from Catalog
                    const catalogItem = await tx.catalogItem.findFirst({
                        where: { partNumber: WIRING_SKU }
                    });

                    if (catalogItem) {
                        await tx.item.create({
                            data: {
                                boardId,
                                category: catalogItem.category || 'Switchboard',
                                subcategory: catalogItem.subcategory || 'Miscellaneous',
                                name: catalogItem.partNumber || WIRING_SKU,
                                partNumber: WIRING_SKU,
                                description: catalogItem.description,
                                unitPrice: catalogItem.unitPrice,
                                labourHours: catalogItem.labourHours,
                                quantity: totalWires,
                                cost: Number(catalogItem.unitPrice) * totalWires,
                                isSystemManaged: true,
                                autoAdded: true,
                                systemTag: SYSTEM_TAG,
                                systemRuleType: 'CONTROL_WIRING_AUTOMATION',
                                notes: 'System Managed'
                            } as any
                        });
                        console.log(`[Control Wiring] Added ${WIRING_SKU} (Qty ${totalWires})`);
                    } else {
                        console.error(`[Control Wiring] Missing Catalog Item for: ${WIRING_SKU}`);
                    }
                }
            } else {
                // totalWires = 0 -> Remove if exists
                if (systemItems.length > 0) {
                    for (const item of systemItems) {
                        await tx.item.delete({ where: { id: item.id } });
                        console.log(`[Control Wiring] Removed ${item.partNumber} (totalWires = 0)`);
                    }
                }
            }
        });
    }
}
