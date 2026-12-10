/**
 * Pure, browser-safe automation rule registries and lookup helpers.
 * Zero Prisma / database / Node.js imports so client components
 * (e.g. SystemItemHoverCard, GuidedBoardContent) can safely read rule metadata.
 */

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

export type FrameType = keyof typeof ACCESSORY_MAP;

export type AccessoryType = 'HANDLE' | 'SHIELD' | 'NONE';

export const getAccessoryType = (sku: string): AccessoryType => {
    if (['LV429338T', 'LV432598T', '33873'].includes(sku)) return 'HANDLE';
    if (['LV429517', 'LV432593', '33628'].includes(sku)) return 'SHIELD';
    return 'NONE';
};

export const getAccessoryFrame = (sku: string): FrameType | null => {
    for (const [frame, map] of Object.entries(ACCESSORY_MAP)) {
        if (map.handle === sku || map.shield === sku) {
            return frame as FrameType;
        }
    }
    return null;
};

export const ATS_BREAKER_GROUPS = {
    GROUP_1_100_250: [
        'BLV429632/29642', 'BLV429642',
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
};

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
    'MCCB_TRIP_BASE': {
        id: 'MCCB_TRIP_BASE',
        handler: 'syncMccbTripBasePairs',
        reason: 'Base unit required for the selected Trip Unit (MCCB).',
        quantityExplanation: '1 Base per Trip Unit.'
    },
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
    'MCB_CHASSIS_LINK': {
        id: 'MCB_CHASSIS_LINK',
        handler: 'applyPairingRules',
        reason: 'Neutral/Earth Link required for MCB Chassis.',
        quantityExplanation: 'Links provisioned based on Chassis pole capacity.'
    },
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
    'TRV00121': 'LV434201',
    'LV434128': 'LV434201',
    'EM27072DMV53X2SN': 'TCD3X630150CMX',
    '48250500': '48250082',
    '48250501': '48250082'
} as const;
