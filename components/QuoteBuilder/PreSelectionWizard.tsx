
import React, { useState, useEffect } from 'react';
import { X, Check, ArrowRight, ArrowLeft, AlertCircle, Plus, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { BoardConfig } from '@/lib/board-item-service';
import { getBusbarPartNumber, getLabourPartNumber } from '@/lib/busbar-mapping';
import { applyBoardPrefix } from '@/lib/board-naming';

import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { ChevronsUpDown } from "lucide-react";

interface PreSelectionWizardProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: (config: BoardConfig) => void;
    initialConfig?: Partial<BoardConfig>;
}

// --- CONSTANTS ---
const BOARD_TYPES = [
    'Main Switchboard (MSB)',
    'Main Distribution Board (MDB)',
    'Distribution Board (DB)',
    'Prewired Whole Current Meter Panel',
    'Supply Authority CT Metering Enclosure 200-400A',
    'Tee-Off-Box Riser',
    'Tee-Off-Box End of Run',
    'Remote Meter Panel with Test Block'
];

const LOCATIONS = ['Indoor', 'Outdoor'];

const ENCLOSURE_TYPES = ['Custom', 'Cubic'];

const MATERIALS_ALL = [
    'Powder Coated Mild Steel',
    'Powder 316 Stainless Steel',
    '316 Stainless Steel Natural Finish',
    'Aluminium',
    'Marine Grade Aluminium'
];

const MATERIALS_CUBIC = ['Mild Steel']; // Cubic restriction

const MATERIALS_OUTDOOR_CUSTOM = [
    'Powder Coated Mild Steel',
    'Powder 316 Stainless Steel',
    '316 Stainless Steel Natural Finish'
];

const YES_NO = ['No', 'Yes'];

const IP_RATINGS = ['IP42', 'IP43', 'IP44', 'IP54', 'IP55', 'IP56', 'IP65', 'IP66'];

const CT_TYPES = ['S', 'T', 'W', 'U']; // Victorian standard
const WC_TYPES = ['100A wiring 3-phase', '100A wiring 1-phase'];

const CURRENT_RATINGS = [
    '63A', '100A', '160A', '250A', '400A', '630A', '800A',
    '1000A', '1250A', '1600A', '2000A', '2500A', '3200A'
];

const TYPE_DEFAULTS: Record<string, Partial<BoardConfig>> = {
    'Main Switchboard (MSB)': { form: '4b', tierCount: 0 },
    'Main Distribution Board (MDB)': { form: '3b', tierCount: 0 },
    'Distribution Board (DB)': { form: '2b', tierCount: 0, currentRating: '250A' },
    'Prewired Whole Current Meter Panel': { form: '1', tierCount: 0, location: 'Indoor', enclosureType: 'Custom' },
    'Supply Authority CT Metering Enclosure 200-400A': { form: '1', tierCount: 0 },
    'Tee-Off-Box Riser': { form: '1', tierCount: 0 },
    'Tee-Off-Box End of Run': { form: '1', tierCount: 0 },
    'Remote Meter Panel with Test Block': { form: '1', tierCount: 0 },
};

// Allowed currents per type (optional filtering)
const ALLOWED_CURRENTS: Record<string, string[]> = {
    'Main Switchboard (MSB)': CURRENT_RATINGS, // All
    'Main Distribution Board (MDB)': ['100A', '160A', '250A', '400A', '630A', '800A'],
    'Distribution Board (DB)': ['63A', '100A', '160A', '250A', '400A'],
    'Prewired Whole Current Meter Panel': ['63A', '100A', '160A', '250A'],
    'Supply Authority CT Metering Enclosure 200-400A': ['250A', '400A'],
    'Tee-Off-Box Riser': ['400A', '630A'],
    'Tee-Off-Box End of Run': ['630A', '800A'],
    'Remote Meter Panel with Test Block': ['1000A', '1250A', '1600A', '2500A', '3200A'],
};

const FORMS = ['1', '2b', '2bi', '3b', '3bih', '4a', '4b', '4aih'];
const FAULT_RATINGS = ['10kA', '25kA', '36kA', '50kA', '70kA'];

const DEFAULT_BOARD_CONFIG: Partial<BoardConfig> = {
    type: '',
    name: 'New Board', // Default placeholder
    location: 'Indoor',
    ipRating: '',
    form: '',
    faultRating: '',
    enclosureType: '',
    material: '',
    currentRating: '',
    spd: '',
    ctMetering: 'No',
    ctType: 'S',
    ctRating: '160A',
    ctQuantity: 1,
    meterPanel: 'No',
    wholeCurrentMetering: 'No',
    wcType: '100A wiring 3-phase',
    wcQuantity: 1,
    wholeCurrentMeters: [],
    drawingRef: 'No',
    drawingRefNumber: '',
    notes: '',
    internalNotes: '',
    tierCount: 0,
    baseRequired: 'No',
    enclosureDepth: '400',
    insulationLevel: 'air',
    totalCompartments: 0,
    isOver50kA: 'No',
    isNonStandardColour: 'No',
    boardWidth: undefined,
    shippingSections: 1,
    cableZones: 'No',
    cableZoneCount: 0,
    includesAcbs: 'No',
    ctSpareProvision: 'No',
    ctSpareQuantity: 1,
    extraForDoorsOver: false,
    bakeliteQty: 1
};

export function getCtTypeFromRating(rating: string): string {
    if (!rating) return 'S';
    const amps = parseInt(rating.replace(/[^0-9]/g, '')) || 0;
    if (amps <= 200) return 'S';
    if (amps <= 800) return 'T';
    if (amps <= 1600) return 'W';
    return 'U';
}

export function getLegacyRatingFromType(type: string): string {
    switch (type) {
        case 'S': return '160A';
        case 'T': return '400A';
        case 'W': return '1200A';
        case 'U': return '2000A';
        default: return '160A';
    }
}

const SegmentedControl = ({ value, onChange, options = ['No', 'Yes'], disabled }: { value: string, onChange: (val: string) => void, options?: string[], disabled?: boolean }) => (
    <div className={cn("flex bg-muted p-1 rounded-lg border border-border w-full", disabled && "opacity-60 cursor-not-allowed")}>
        {options.map(option => {
            const isSelected = value === option;
            return (
                <button
                    key={option}
                    type="button"
                    disabled={disabled}
                    className={cn(
                        "flex-1 py-1.5 text-xs text-center font-semibold rounded-md transition-all duration-200 outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                        isSelected
                            ? "bg-card text-blue-700 dark:text-blue-300 shadow-sm ring-1 ring-border"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted"
                    )}
                    onClick={(e) => {
                        e.preventDefault();
                        if (!disabled) onChange(option);
                    }}
                >
                    {option}
                </button>
            );
        })}
    </div>
);

type SearchOption = string | { value: string; label: string };

const SearchableSelect = ({
    value,
    onChange,
    options,
    placeholder = "Select...",
    disabled = false
}: {
    value: string;
    onChange: (val: string) => void;
    options: SearchOption[];
    placeholder?: string;
    disabled?: boolean;
}) => {
    const [open, setOpen] = useState(false);

    const normalizedOptions = options.map(opt =>
        typeof opt === 'string' ? { value: opt, label: opt } : opt
    );

    const selectedLabel = normalizedOptions.find(opt => opt.value === value)?.label || value;

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    disabled={disabled}
                    className="w-full justify-between font-normal bg-card border-input text-foreground focus:ring-2 focus:ring-green-500 h-[38px] px-3 py-2 text-sm"
                >
                    {selectedLabel ? selectedLabel : <span className="text-muted-foreground">{placeholder}</span>}
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-full p-0" align="start">
                <Command>
                    <CommandInput placeholder="Search..." />
                    <CommandList>
                        <CommandEmpty>No results found.</CommandEmpty>
                        <CommandGroup>
                            {normalizedOptions.map((option) => (
                                <CommandItem
                                    key={option.value}
                                    value={option.label}
                                    onSelect={() => {
                                        onChange(value === option.value ? "" : option.value);
                                        setOpen(false);
                                    }}
                                >
                                    <Check
                                        className={cn(
                                            "mr-2 h-4 w-4",
                                            value === option.value ? "opacity-100" : "opacity-0"
                                        )}
                                    />
                                    {option.label}
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
};

const SelectableCards = ({
    value,
    onChange,
    options
}: {
    value: string,
    onChange: (val: string) => void,
    options: { value: string, label: string }[]
}) => {
    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 w-full">
            {options.map(opt => {
                const isSelected = value === opt.value;
                return (
                    <button
                        key={opt.value}
                        type="button"
                        className={cn(
                            "flex items-center justify-center p-3 h-full min-h-[60px] text-xs text-center font-medium rounded-lg border transition-all duration-200 outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                            isSelected
                                ? "bg-blue-50 dark:bg-blue-950/40 border-blue-500 text-blue-800 dark:text-blue-300 shadow-sm ring-1 ring-blue-500"
                                : "bg-card border-input text-muted-foreground hover:bg-muted/60 hover:border-gray-400 hover:-translate-y-0.5"
                        )}
                        onClick={(e) => {
                            e.preventDefault();
                            onChange(opt.value);
                        }}
                    >
                        <span className="line-clamp-2">{opt.label}</span>
                    </button>
                );
            })}
        </div>
    );
};

export default function PreSelectionWizard({ isOpen, onClose, onConfirm, initialConfig }: PreSelectionWizardProps) {
    const [step, setStep] = useState(1); // 1: Basics, 2: Construction, 3: Functional

    // Config State
    const [config, setConfig] = useState<Partial<BoardConfig>>(DEFAULT_BOARD_CONFIG);
    const [isBakeliteOverridden, setIsBakeliteOverridden] = useState(false);
    const [isMeterPanelOverridden, setIsMeterPanelOverridden] = useState(false);

    const [validationError, setValidationError] = useState<string | null>(null);

    // Reset or Load Initial Config
    useEffect(() => {
        if (isOpen) {
            setStep(1); // Always start at step 1 on open
            setIsBakeliteOverridden(false);
            if (initialConfig && Object.keys(initialConfig).length > 0) {
                const newConfig = { ...initialConfig };
                // Migration: legacy enclosureType cleanup
                if (newConfig.enclosureType && !['Custom', 'Cubic'].includes(newConfig.enclosureType)) {
                    newConfig.material = newConfig.enclosureType;
                    newConfig.enclosureType = 'Custom';
                }

                // Migration: Single WC -> List (if missing list but has legacy Yes)
                if (newConfig.wholeCurrentMetering === 'Yes' && (!newConfig.wholeCurrentMeters || newConfig.wholeCurrentMeters.length === 0)) {
                    newConfig.wholeCurrentMeters = [{
                        type: newConfig.wcType || '100A wiring 3-phase',
                        quantity: newConfig.wcQuantity || 1
                    }];
                }

                if (newConfig.wholeCurrentMetering === 'Yes' && newConfig.bakeliteQty !== undefined) {
                    const total = (newConfig.wholeCurrentMeters || []).reduce((a, b) => a + (b.quantity || 1), 0);
                    if (newConfig.bakeliteQty !== total) {
                        setIsBakeliteOverridden(true);
                    }
                }

                // Merge on top of defaults to ensure no missing fields
                setConfig({ ...DEFAULT_BOARD_CONFIG, ...newConfig });
                setIsMeterPanelOverridden(true); // Existing board, respect whatever is there
            } else {
                // Reset defaults completely
                setConfig(DEFAULT_BOARD_CONFIG);
            }
        }
    }, [isOpen, initialConfig]);

    // --- DEPENDENCY RULES & HELPERS ---

    // 1. Enclosure Type Logic
    const getEnclosureOptions = () => {
        // If Outdoor, ONLY Custom is allowed.
        if (config.location === 'Outdoor') return ['Custom'];
        return ENCLOSURE_TYPES;
    };

    const getMaterialOptions = () => {
        if (config.enclosureType === 'Cubic') return ['Powder Coated Mild Steel'];
        if (config.location === 'Outdoor' && config.enclosureType === 'Custom') {
            return [
                'Powder Coated Mild Steel',
                'Powder 316 Stainless Steel',
                '316 Stainless Steel Natural Finish'
            ];
        }
        return MATERIALS_ALL;
    };

    const getIpOptions = () => {
        if (config.location === 'Outdoor') return ['IP56', 'IP65']; // Outdoor default restriction (example logic, simplified per user request to imply high IP)
        // Standard logic
        const { enclosureType, location } = config;
        if (enclosureType === 'Cubic') {
            return ['IP42', 'IP43', 'IP44', 'IP54'];
        }
        if (enclosureType === 'Custom') {
            if (location === 'Outdoor') return ['IP54', 'IP55', 'IP56', 'IP65'];
            return ['IP42', 'IP43', 'IP44', 'IP54', 'IP55', 'IP56', 'IP65', 'IP66'];
        }
        return ['IP42'];
    };

    const getCurrentOptions = () => {
        if (config.type && ALLOWED_CURRENTS[config.type]) {
            return ALLOWED_CURRENTS[config.type];
        }
        return CURRENT_RATINGS;
    };

    const getFormOptions = () => {
        // Logic: High fault rating usually requires higher form, but keeping flexible
        return FORMS;
    };

    // Auto-fill defaults on Type Change
    const handleTypeChange = (newType: string) => {
        const defaults = TYPE_DEFAULTS[newType] || {};

        // Calculate new name with smart prefix swapping
        // We pass the current name (config.name) to preserve custom text if it exists
        const newName = applyBoardPrefix(newType, config.name || '');

        setConfig(prev => ({
            ...prev,
            type: newType,
            ...defaults,
            name: newName
        }));
    };

    // Enforce consistency when Location/Enclosure changes
    useEffect(() => {
        // Rule: Outdoor -> Custom Only
        if (config.location === 'Outdoor' && config.enclosureType === 'Cubic') {
            // Force reset to Custom
            setConfig(prev => ({ ...prev, enclosureType: 'Custom' }));
        }

        // Rule: Cubic -> Mild Steel Only
        if (config.enclosureType === 'Cubic') {
            if (config.material !== 'Mild Steel') {
                setConfig(prev => ({ ...prev, material: 'Mild Steel' }));
            }
            // Cubic has limited IP. If current IP is not in allowed list, reset.
            const allowedIPs = ['IP42', 'IP43', 'IP44', 'IP54'];
            if (config.ipRating && !allowedIPs.includes(config.ipRating)) {
                setConfig(prev => ({ ...prev, ipRating: '' }));
            }
        }

        // Rule: Outdoor Custom -> Strict Material List check
        if (config.location === 'Outdoor' && config.enclosureType === 'Custom') {
            if (!MATERIALS_OUTDOOR_CUSTOM.includes(config.material || '')) {
                // If current material is not in allowed list, reset it
                setConfig(prev => ({ ...prev, material: '' }));
            }
        }
    }, [config.location, config.enclosureType]);

    // NEW: Depth Automation Logic (Added 2026-01-22)
    useEffect(() => {
        // Only automate if we have a current rating.
        // If user manually changes depth later, this effect might overwrite it if dependencies change.
        // To allow manual override, we might strictly only run this when dependencies change, which is standard.
        if (!config.currentRating) return;

        const amps = parseInt(config.currentRating.replace(/[^0-9]/g, '')) || 0;
        let newDepth = '400'; // Default Scenario A

        if (amps <= 400) {
            newDepth = '400';
        } else if (amps > 400 && amps <= 1600) {
            newDepth = '600'; // Scenario B
        } else if (amps >= 1600 && config.includesAcbs === 'Yes') {
            newDepth = '800'; // Scenario C
        } else if (amps >= 1600) {
            newDepth = '600'; // Fallback for high current but NO ACBs? Or should it be 800?
            // "800mm Depth: ... AND the board Includes ACBs."
            // Implies if NO ACBs, default to 600? Or 400?
            // Usually high current needs depth. Let's assume 600 is safer max unless ACBs.
            // Or maybe > 1600A always needs 600 at least.
        }

        // Only update if different to avoid loops
        if (config.enclosureDepth !== newDepth) {
            setConfig(prev => ({ ...prev, enclosureDepth: newDepth }));
        }

    }, [config.currentRating, config.includesAcbs]);

    // Automation: CT Metering Panel Defaulting
    useEffect(() => {
        if (config.ctMetering === 'Yes') {
            if (config.meterPanel !== 'Yes') {
                setConfig(prev => ({ ...prev, meterPanel: 'Yes' }));
            }
        }
    }, [config.ctMetering]);



    // --- NAVIGATION ---
    const canProceed = () => {
        if (step === 1) {
            // Must have: Type, Name, Location, Enclosure, Material
            return !!config.type && !!config.name && !!config.location && !!config.enclosureType && !!config.material;
        }
        if (step === 2) {
            // New Step 2: Functional (Previously Step 3)
            // No strict validation required for Functional step as per existing logic
            return true;
        }
        if (step === 3) {
            // New Step 3: Construction (Previously Step 2)
            // Cable Zones
            if (config.cableZones === 'Yes' && (!config.cableZoneCount || config.cableZoneCount < 1)) {
                return false;
            }

            // Shipping Validation: If width > 4000mm, must have >1 shipping sections
            if ((config.boardWidth || 0) > 4000 && (config.shippingSections || 1) < 2) {
                return false;
            }

            // Cubic & Custom Validation: Must have at least 1 compartment
            if (['Cubic', 'Custom'].includes(config.enclosureType || '') && (!config.totalCompartments || config.totalCompartments < 1)) {
                return false;
            }

            return true;
        }
        return true;
    };

    const handleNext = () => {
        if (canProceed()) setStep(prev => prev + 1);
        else setValidationError("Please complete all required fields.");
    };

    const handleBack = () => {
        setStep(prev => prev - 1);
        setValidationError(null);
    };

    const handleConfirm = () => {
        // Final Validation
        if (!config.type || !config.name) {
            setValidationError('Board Type and Name are required.');
            return;
        }
        // Outdoor check just in case
        if (config.location === 'Outdoor' && config.enclosureType === 'Cubic') {
            setValidationError('Outdoor Cubic enclosures are not allowed.');
            return;
        }

        // Enforce Naming Convention one last time
        const finalName = applyBoardPrefix(config.type, config.name);
        // Update config locally before sending (optional, but good for consistency if we were staying open)
        // Actually we just pass the fixed config to onConfirm
        const finalConfig = { ...config, name: finalName };

        onConfirm(finalConfig as BoardConfig);
        onClose();
    };


    if (!isOpen) return null;

    // --- RENDER STEPS ---

    const renderStep1 = () => (
        <div className="space-y-6 animate-in fade-in active:fade-out duration-300">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="col-span-1 md:col-span-2 space-y-1">
                    <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Board Type <span className="text-red-500">*</span></label>
                    <select
                        className="w-full p-2.5 bg-muted/50 border border-input rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm font-medium text-foreground"
                        value={config.type}
                        onChange={e => handleTypeChange(e.target.value)}
                    >
                        <option value="">Select Board Type...</option>
                        {BOARD_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                </div>

                <div className="space-y-1">
                    <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Board Name <span className="text-red-500">*</span></label>
                    <input
                        type="text"
                        className="w-full p-2.5 bg-muted/50 border border-input rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm font-medium text-foreground"
                        placeholder="e.g. MSB-01"
                        value={config.name ?? ""}
                        onChange={e => setConfig({ ...config, name: e.target.value })}
                    />
                </div>

                <div className="space-y-2">
                    <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Location <span className="text-red-500">*</span></label>
                    <SegmentedControl
                        value={config.location || ''}
                        onChange={v => {
                            setConfig({ ...config, location: v, ipRating: '' });
                        }}
                        options={LOCATIONS}
                    />
                </div>

                <div className="space-y-2">
                    <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Enclosure Type <span className="text-red-500">*</span></label>
                    <SegmentedControl
                        value={config.enclosureType || ''}
                        onChange={v => setConfig({ ...config, enclosureType: v, material: '', ipRating: '' })}
                        options={getEnclosureOptions()}
                    />
                    {config.location === 'Outdoor' && (
                        <p className="text-[10px] text-orange-600 font-medium mt-1">Outdoor boards must be Custom.</p>
                    )}
                </div>

                <div className="space-y-3">
                    <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Material <span className="text-red-500">*</span></label>
                    {(() => {
                        const opts = getMaterialOptions();
                        if (opts.length === 0) {
                            return (
                                <select disabled className="w-full p-2.5 bg-muted/50 border border-input rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm font-medium text-foreground opacity-60">
                                    <option value="">Select Enclosure First...</option>
                                </select>
                            );
                        }
                        if (opts.length <= 6) { // Expanded to 6 items to handle the requested cluttered indoor view via grid
                            return (
                                <SelectableCards
                                    value={config.material || ''}
                                    onChange={v => setConfig({ ...config, material: v })}
                                    options={opts.map(m => ({ value: m, label: m }))}
                                />
                            );
                        }
                        return (
                            <SearchableSelect
                                value={config.material || ''}
                                onChange={v => setConfig({ ...config, material: v })}
                                options={opts}
                                placeholder="Select Material..."
                            />
                        );
                    })()}
                </div>

                <div className="space-y-1">
                    <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">IP Rating</label>
                    <SearchableSelect
                        value={config.ipRating || ''}
                        onChange={v => setConfig({ ...config, ipRating: v })}
                        options={getIpOptions()}
                        disabled={!config.enclosureType}
                        placeholder="Select IP..."
                    />
                </div>

            </div>
        </div>
    );

    const renderStep2 = () => (
        <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
            <div className="bg-muted/50 p-6 rounded-lg border border-border">
                <h3 className="text-sm font-bold text-foreground mb-4 flex items-center gap-2">
                    <div className="w-1 h-5 bg-orange-500 rounded-full"></div>
                    Construction Parameters
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-1">
                        <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Total No. of Tiers <span className="text-red-500">*</span></label>
                        <input
                            type="number"
                            min="0"
                            max="20"
                            className="w-full p-2.5 bg-card border border-input rounded-lg text-sm text-foreground"
                            value={config.tierCount ?? 0}
                            onChange={e => setConfig({ ...config, tierCount: parseInt(e.target.value) || 0 })}
                            placeholder="0"
                        />
                        <p className="text-xs text-muted-foreground mt-1">Includes cable zones + equipment tiers</p>
                    </div>

                    {/* Total Compartments - NOW ALWAYS VISIBLE for Cubic & Custom (Updated 2026-02-20) */}
                    {['Cubic', 'Custom'].includes(config.enclosureType || '') && (
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Total No. of Compartments <span className="text-red-500">*</span></label>
                            <input
                                type="number"
                                min="1"
                                className="w-full p-2.5 bg-card border border-input rounded-lg text-sm text-foreground"
                                value={config.totalCompartments ?? ""}
                                onChange={e => setConfig({ ...config, totalCompartments: parseInt(e.target.value) || 0 })}
                                placeholder="e.g. 5"
                            />
                            <p className="text-xs text-muted-foreground mt-1">Required for {config.enclosureType} pricing calculations</p>
                        </div>
                    )}

                    <div className="space-y-2">
                        <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Base Required</label>
                        <SegmentedControl
                            value={config.baseRequired || 'No'}
                            onChange={v => setConfig({ ...config, baseRequired: v })}
                        />
                        <p className="text-xs text-muted-foreground mt-1">Adds base implementation charge</p>
                    </div>

                    {/* Extra for Doors Over - ONLY for Custom boards */}
                    {config.enclosureType === 'Custom' && (
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Extra for Doors Over</label>
                            <SegmentedControl
                                value={config.extraForDoorsOver ? 'Yes' : 'No'}
                                onChange={v => setConfig({ ...config, extraForDoorsOver: v === 'Yes' })}
                            />
                            <p className="text-xs text-muted-foreground mt-1">Adds doors over the equipment tiers</p>
                        </div>
                    )}
                </div>

                {/* Enclosure Depth - NOW ALWAYS VISIBLE (Updated 2026-01-22) */}
                <div className="mt-6 border-t border-border pt-4">
                    <div className="space-y-2 w-full">
                        <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Enclosure Depth</label>
                        <SelectableCards
                            value={config.enclosureDepth || '400'}
                            onChange={v => setConfig({ ...config, enclosureDepth: v })}
                            options={[
                                { value: '400', label: '400mm (Standard)' },
                                { value: '600', label: '600mm' },
                                { value: '800', label: '800mm' },
                            ]}
                        />
                        <p className="text-xs text-muted-foreground mt-1">Automatically selected based on rating, but can be manually overridden. Deeper enclosures effect cost.</p>
                    </div>
                </div>

                {/* Shipping & Reconnection Logic (Added 2025-12-15) */}
                <div className="mt-6 border-t border-border pt-4">
                    <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Shipping & Dimensions</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Board Width (mm)</label>
                            <input
                                type="number"
                                min="0"
                                className="w-full p-2.5 bg-card border border-input rounded-lg text-sm text-foreground"
                                value={config.boardWidth ?? ""}
                                onChange={e => setConfig({ ...config, boardWidth: parseFloat(e.target.value) || undefined })}
                                placeholder="e.g. 3800"
                            />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Shipping Sections</label>
                            <input
                                type="number"
                                min="1"
                                className="w-full p-2.5 bg-card border border-input rounded-lg text-sm text-foreground"
                                value={config.shippingSections ?? 1}
                                onChange={e => setConfig({ ...config, shippingSections: parseInt(e.target.value) || 1 })}
                            />
                        </div>
                    </div>

                    {/* Error if Width > 4000mm AND Shipping Sections is 1 */}
                    {(config.boardWidth || 0) > 4000 && (config.shippingSections || 1) < 2 && (
                        <div className="mt-3 p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 rounded-md flex items-start gap-3 animate-in fade-in slide-in-from-top-1">
                            <AlertCircle size={18} className="text-red-600 dark:text-red-300 shrink-0 mt-0.5" />
                            <div className="text-xs text-red-800 dark:text-red-300">
                                <p className="font-bold mb-1">Invalid Configuration</p>
                                <p>Board width exceeds 4m (4000mm). You <strong>must</strong> increase the <strong>Shipping Sections</strong> to at least 2.</p>
                            </div>
                        </div>
                    )}
                </div>

                {/* Cable Zones (Added 2025-12-23) */}
                <div className="mt-6 border-t border-border pt-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Cable Zones?</label>
                            <SegmentedControl
                                value={config.cableZones || 'No'}
                                onChange={v => setConfig({ ...config, cableZones: v })}
                            />
                        </div>

                        {config.cableZones === 'Yes' && (
                            <div className="space-y-1 animate-in fade-in slide-in-from-top-2">
                                <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Number of Cable Zones</label>
                                <input
                                    type="number"
                                    min="1"
                                    className="w-full p-2.5 bg-card border border-input rounded-lg text-sm text-foreground"
                                    value={config.cableZoneCount ?? ""}
                                    onChange={e => setConfig({ ...config, cableZoneCount: parseInt(e.target.value) || 0 })}
                                    placeholder="Number of zones..."
                                />
                            </div>
                        )}
                    </div>
                </div>

                {/* Cubic Options */}
                {config.enclosureType === 'Cubic' && (
                    <div className="mt-6 border-t border-border pt-4 space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="space-y-2">
                                <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Is Switchboard Over 50kA?</label>
                                <SegmentedControl
                                    value={config.isOver50kA || 'No'}
                                    onChange={v => setConfig({ ...config, isOver50kA: v })}
                                />
                            </div>

                            <div className="space-y-2">
                                <label className="text-xs font-bold text-foreground/85 uppercase tracking-wider">Non-standard Colour?</label>
                                <SegmentedControl
                                    value={config.isNonStandardColour || 'No'}
                                    onChange={v => setConfig({ ...config, isNonStandardColour: v })}
                                />
                            </div>
                        </div>
                    </div>
                )}
            </div>

            <div className="p-4 bg-blue-50 dark:bg-blue-950/40 rounded-lg border border-blue-100 dark:border-blue-800/60">
                <p className="text-xs text-blue-700 dark:text-blue-300 flex items-start gap-2">
                    <AlertCircle size={14} className="mt-0.5 shrink-0" />
                    Tiers and Base options directly affect the quantity of hardware and delivery items added to the quote.
                </p>
            </div>
        </div>
    );

    const renderStep3 = () => (
        <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300 max-h-[60vh] overflow-visible pr-2 pb-10">
            {/* Electrical Specs */}
            <div className="bg-muted/50 p-4 rounded-lg border border-border relative z-50">
                <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2">
                    <div className="w-1 h-4 bg-green-500 rounded-full"></div>
                    Electrical & Functional
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 relative z-50">
                    <div className="relative z-40">
                        <label className="block text-xs font-semibold text-muted-foreground mb-1">Current Rating</label>
                        <SearchableSelect
                            value={config.currentRating || ''}
                            onChange={v => setConfig({ ...config, currentRating: v })}
                            options={getCurrentOptions()}
                        />
                    </div>
                    <div className="relative z-30">
                        <label className="block text-xs font-semibold text-muted-foreground mb-1">Fault Rating</label>
                        <SearchableSelect
                            value={config.faultRating || ''}
                            onChange={v => setConfig({ ...config, faultRating: v })}
                            options={FAULT_RATINGS}
                        />
                    </div>
                    <div className="relative z-50">
                        <label className="block text-xs font-semibold text-muted-foreground mb-1">Form of Segregation</label>
                        <SearchableSelect
                            value={config.form || ''}
                            onChange={v => setConfig({ ...config, form: v })}
                            options={getFormOptions().map(f => ({ value: f, label: `Form ${f}` }))}
                            placeholder="Select..."
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-muted-foreground mb-2">Include SPD?</label>
                        <SegmentedControl
                            value={config.spd || 'No'}
                            onChange={v => setConfig({ ...config, spd: v })}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-muted-foreground mb-2">Includes ACBs?</label>
                        <SegmentedControl
                            value={config.includesAcbs || 'No'}
                            onChange={v => setConfig({ ...config, includesAcbs: v })}
                        />
                    </div>
                </div>
            </div>

            {/* Metering */}
            <div className="bg-muted/50 p-4 rounded-lg border border-border">
                <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2">
                    <div className="w-1 h-4 bg-purple-500 rounded-full"></div>
                    Metering & Accessories
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* CT Metering */}
                    <div className="bg-card p-3 rounded border border-border space-y-3">
                        <div className="flex justify-between items-center">
                            <label className="text-xs font-bold text-foreground/85">CT Metering</label>
                            <div className="w-28">
                                <SegmentedControl
                                    value={config.ctMetering || 'No'}
                                    onChange={v => {
                                        setConfig({ ...config, ctMetering: v });
                                    }}
                                />
                            </div>
                        </div>
                        {config.ctMetering === 'Yes' && (() => {
                            const isLegacy = !config.ctRating && !!config.ctType;
                            const legacyRating = isLegacy ? getLegacyRatingFromType(config.ctType!) : '';
                            
                            const displayAssemblies = config.ctAssemblies || [{
                                rating: config.ctRating || legacyRating || '',
                                quantity: config.ctQuantity ?? 1
                            }];

                            const boardAmps = parseInt((config.currentRating || '').replace(/[^0-9]/g, '')) || 0;

                            const generatedItems = new Map<string, number>();
                            displayAssemblies.forEach(a => {
                                const r = a.rating;
                                const q = a.quantity || 1;
                                if (r) {
                                    const bb = getBusbarPartNumber(r, config.enclosureType || '');
                                    if (bb) generatedItems.set(bb, (generatedItems.get(bb) || 0) + q);
                                    
                                    const lab = getLabourPartNumber(r);
                                    if (lab) generatedItems.set(lab, (generatedItems.get(lab) || 0) + q);
                                    
                                    const type = getCtTypeFromRating(r);
                                    if (type) generatedItems.set(`CT-${type}-TYPE`, (generatedItems.get(`CT-${type}-TYPE`) || 0) + q);
                                }
                            });

                            return (
                                <div className="pt-2 border-t border-border space-y-3">
                                    {displayAssemblies.map((assembly, index) => {
                                        const ctAmps = parseInt(assembly.rating.replace(/[^0-9]/g, '')) || 0;
                                        const isOverBoardRating = boardAmps > 0 && ctAmps > boardAmps;
                                        const displayType = getCtTypeFromRating(assembly.rating);

                                        return (
                                            <div key={index} className="space-y-2 pb-3 border-b border-gray-50 last:border-0 last:pb-0">
                                                <div className="flex gap-2 items-end">
                                                    <div className="flex-1">
                                                        <label className="text-[10px] text-muted-foreground block">Current Rating</label>
                                                        <select
                                                            className="w-full p-1.5 bg-card border border-input rounded text-xs text-foreground focus:ring-2 focus:ring-purple-500 outline-none"
                                                            value={assembly.rating}
                                                            onChange={e => {
                                                                const newAssemblies = [...displayAssemblies];
                                                                newAssemblies[index] = { ...assembly, rating: e.target.value };
                                                                setConfig({ ...config, ctAssemblies: newAssemblies });
                                                            }}
                                                        >
                                                            <option value="" disabled>Select Rating...</option>
                                                            {CURRENT_RATINGS
                                                                .filter(r => (parseInt(r.replace(/[^0-9]/g, '')) || 0) >= 100)
                                                                .map(r => (
                                                                <option key={r} value={r}>{r} ({getCtTypeFromRating(r)}-Type)</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                    <div className="w-16">
                                                        <label className="text-[10px] text-muted-foreground block mb-1">Qty</label>
                                                        <input
                                                            type="number"
                                                            min="1"
                                                            className="w-full p-1.5 bg-card border border-input rounded text-xs text-foreground focus:ring-2 focus:ring-purple-500 outline-none"
                                                            value={assembly.quantity ?? 1}
                                                            onChange={e => {
                                                                const newAssemblies = [...displayAssemblies];
                                                                newAssemblies[index] = { ...assembly, quantity: parseInt(e.target.value) || 1 };
                                                                setConfig({ ...config, ctAssemblies: newAssemblies });
                                                            }}
                                                        />
                                                    </div>
                                                    {displayAssemblies.length > 1 && (
                                                        <button
                                                            onClick={() => {
                                                                const newAssemblies = [...displayAssemblies];
                                                                newAssemblies.splice(index, 1);
                                                                setConfig({ ...config, ctAssemblies: newAssemblies });
                                                            }}
                                                            className="p-1.5 text-muted-foreground hover:text-red-500 hover:bg-red-50 dark:bg-red-950/40 rounded transition-colors mb-0.5"
                                                            title="Remove Assembly"
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    )}
                                                </div>
                                                <div className="flex flex-col gap-1">
                                                    {isOverBoardRating && (
                                                        <p className="text-[10px] text-orange-600 flex items-start gap-1 font-medium animate-in fade-in">
                                                            <AlertCircle size={12} className="shrink-0 mt-0.5" />
                                                            Warning: CT Rating exceeds Main Board Rating
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}

                                    <button
                                        onClick={() => {
                                            const newAssemblies = [...displayAssemblies];
                                            newAssemblies.push({ rating: '400A', quantity: 1 });
                                            setConfig({ ...config, ctAssemblies: newAssemblies });
                                        }}
                                        className="w-full py-1.5 flex items-center justify-center gap-1.5 text-[11px] font-medium text-purple-600 bg-purple-50 hover:bg-purple-100 rounded border border-purple-200 transition-colors"
                                    >
                                        <Plus size={12} />
                                        Add CT Assembly
                                    </button>

                                    <div className="mt-2 pl-1 border-l-2 border-blue-200 dark:border-blue-800/60 animate-in fade-in bg-muted/50 p-2 rounded-r">
                                        {generatedItems.size === 0 ? (
                                            <p className="text-[10px] text-muted-foreground italic">Awaiting CT Rating selection...</p>
                                        ) : (
                                            <>
                                                <p className="text-[10px] text-muted-foreground font-bold mb-1">Will generate:</p>
                                                <ul className="text-[10px] text-muted-foreground font-medium list-disc ml-4 space-y-0.5">
                                                    {Array.from(generatedItems.entries()).map(([part, qty]) => (
                                                        <li key={part}>{part} x{qty}</li>
                                                    ))}
                                                </ul>
                                            </>
                                        )}
                                    </div>
                                </div>
                            );
                        })()}
                    </div>

                    {/* CT Spare Provisioning */}
                    <div className="bg-card p-3 rounded border border-border space-y-3">
                        <div className="flex justify-between items-center">
                            <label className="text-xs font-bold text-foreground/85">Spare CT / Space</label>
                            <div className="w-28">
                                <SegmentedControl
                                    value={config.ctSpareProvision || 'No'}
                                    onChange={v => setConfig({ ...config, ctSpareProvision: v })}
                                />
                            </div>
                        </div>
                        {config.ctSpareProvision === 'Yes' && (
                            <div className="pt-2 border-t border-border">
                                <div>
                                    <label className="text-[10px] text-muted-foreground block">Quantity</label>
                                    <input
                                        type="number"
                                        min="1"
                                        className="w-full p-1.5 bg-card border border-input rounded text-xs text-foreground focus:ring-2 focus:ring-purple-500 outline-none"
                                        value={config.ctSpareQuantity ?? 1}
                                        onChange={e => setConfig({ ...config, ctSpareQuantity: parseInt(e.target.value) || 1 })}
                                    />
                                    <p className="text-[9px] text-muted-foreground mt-1">
                                        Note: Adds full CT infrastructure (Wiring, Panels) but excludes CT Coils.
                                    </p>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Whole Current */}
                    <div className="bg-card p-3 rounded border border-border space-y-3">
                        <div className="flex justify-between items-center">
                            <label className="text-xs font-bold text-foreground/85">Whole-Current</label>
                            <div className="w-28">
                                <SegmentedControl
                                    value={config.wholeCurrentMetering || 'No'}
                                    onChange={val => {
                                        let newMeters = config.wholeCurrentMeters || [];

                                        if (val === 'Yes') {
                                            // If turning ON and empty, add default
                                            if (newMeters.length === 0) {
                                                newMeters = [{ type: config.wcType || '100A wiring 3-phase', quantity: config.wcQuantity || 1 }];
                                            }
                                            setConfig({ ...config, wholeCurrentMetering: val, wholeCurrentMeters: newMeters, bakeliteQty: config.bakeliteQty ?? 1 });
                                            setIsBakeliteOverridden(false);
                                        } else {
                                            // If turning OFF, explicit clear
                                            newMeters = [];
                                            setConfig({ ...config, wholeCurrentMetering: val, wholeCurrentMeters: newMeters, bakeliteQty: undefined });
                                            setIsBakeliteOverridden(false);
                                        }
                                    }}
                                />
                            </div>
                        </div>
                        {config.wholeCurrentMetering === 'Yes' && (
                            <div className="pt-2 border-t border-border space-y-3">
                                <div className="p-2 bg-blue-50/50 dark:bg-blue-950/40 rounded border border-blue-100 dark:border-blue-800/60">
                                    <label className="text-[10px] text-muted-foreground block mb-1">Bakelite Gland Plate Qty</label>
                                    <input
                                        type="number"
                                        min="0"
                                        className="w-full p-1.5 bg-card border border-input rounded text-xs text-foreground focus:ring-2 focus:ring-purple-500 outline-none"
                                        value={config.bakeliteQty ?? 1}
                                        onChange={e => {
                                            const val = e.target.value;
                                            setIsBakeliteOverridden(true);
                                            setConfig({ ...config, bakeliteQty: val === '' ? 0 : parseInt(val) });
                                        }}
                                    />
                                </div>

                                {/* Ensure valid state if empty (should be migrated by useEffect, but good fallback) */}
                                {(!config.wholeCurrentMeters || config.wholeCurrentMeters.length === 0) && (() => {
                                    // Auto-fix empty list if Yes is selected
                                    const defaultMeters = [{ type: config.wcType || '100A wiring 3-phase', quantity: config.wcQuantity || 1 }];
                                    // We can't set state during render. We rely on the "Add" button or initialization.
                                    // Actually, let's just render the default if empty, but effectively it should be in state.
                                    // Better: The useEffect handles distinct "initial" load.
                                    // If user toggled "Yes" just now:
                                    return <div className="text-xs text-red-500">Please add a meter.</div>;
                                })()}

                                {(config.wholeCurrentMeters || []).map((meter, index) => (
                                    <div key={index} className="flex gap-2 items-end bg-muted/50 p-2 rounded">
                                        <div className="flex-grow">
                                            <label className="text-[10px] text-muted-foreground block mb-1">Type</label>
                                            <select
                                                className="w-full p-1.5 bg-card border border-input rounded text-xs text-foreground focus:ring-2 focus:ring-purple-500 outline-none"
                                                value={meter.type}
                                                onChange={e => {
                                                    const newMeters = [...(config.wholeCurrentMeters || [])];
                                                    newMeters[index] = { ...meter, type: e.target.value };
                                                    setConfig({ ...config, wholeCurrentMeters: newMeters });
                                                }}
                                            >
                                                {WC_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                                            </select>
                                        </div>
                                        <div className="w-16">
                                            <label className="text-[10px] text-muted-foreground block mb-1">Qty</label>
                                            <input
                                                type="number"
                                                min="1"
                                                className="w-full p-1.5 bg-card border border-input rounded text-xs text-foreground focus:ring-2 focus:ring-purple-500 outline-none"
                                                value={meter.quantity ?? 1}
                                                onChange={e => {
                                                    const newMeters = [...(config.wholeCurrentMeters || [])];
                                                    newMeters[index] = { ...meter, quantity: parseInt(e.target.value) || 1 };
                                                    const updates: any = { wholeCurrentMeters: newMeters };
                                                    setConfig({ ...config, ...updates });
                                                }}
                                            />
                                        </div>
                                        <button
                                            onClick={() => {
                                                const newMeters = [...(config.wholeCurrentMeters || [])];
                                                newMeters.splice(index, 1);
                                                const updates: any = { wholeCurrentMeters: newMeters };
                                                setConfig({ ...config, ...updates });
                                            }}
                                            className="p-1.5 text-muted-foreground hover:text-red-500 hover:bg-red-50 dark:bg-red-950/40 rounded transition-colors mb-0.5"
                                            title="Remove Meter"
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    </div>
                                ))}

                                <button
                                    onClick={() => {
                                        const newMeters = [...(config.wholeCurrentMeters || [])];
                                        newMeters.push({ type: '100A wiring 3-phase', quantity: 1 });
                                        const updates: any = { wholeCurrentMeters: newMeters };
                                        setConfig({ ...config, ...updates });
                                    }}
                                    className="w-full py-2 flex items-center justify-center gap-2 text-xs font-medium text-purple-600 bg-purple-50 hover:bg-purple-100 rounded border border-purple-200 transition-colors"
                                >
                                    <Plus size={14} />
                                    Add Meter Type
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                    <div>
                        <label className="block text-xs font-semibold text-muted-foreground mb-2">Meter Panel Included</label>
                        <SegmentedControl
                            value={config.meterPanel || 'No'}
                            onChange={v => {
                                setConfig({ ...config, meterPanel: v });
                                setIsMeterPanelOverridden(true);
                            }}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-muted-foreground mb-2">Drawing Ref</label>
                        <SegmentedControl
                            value={config.drawingRef || 'No'}
                            onChange={v => setConfig({ ...config, drawingRef: v })}
                        />
                        {config.drawingRef === 'Yes' && (
                            <input
                                type="text"
                                className="w-full mt-2 p-2 bg-card border border-input rounded-md text-sm text-foreground focus:ring-2 focus:ring-purple-500 outline-none"
                                placeholder="Ref Number..."
                                value={config.drawingRefNumber ?? ""}
                                onChange={e => setConfig({ ...config, drawingRefNumber: e.target.value })}
                            />
                        )}
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6 pt-4 border-t border-border">
                    <div>
                        <label className="block text-[11px] uppercase tracking-wider font-bold text-muted-foreground mb-2">Customer Notes</label>
                        <p className="text-[10px] text-muted-foreground mb-2 italic">Appears in exported quote document - visible to customers.</p>
                        <textarea
                            className="w-full p-2.5 bg-card border border-input rounded-lg text-sm text-foreground focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none transition-shadow"
                            rows={3}
                            placeholder="Customer-facing notes..."
                            value={config.notes ?? ""}
                            onChange={e => setConfig({ ...config, notes: e.target.value })}
                        />
                    </div>
                    <div>
                        <label className="block text-[11px] uppercase tracking-wider font-bold text-blue-600 dark:text-blue-400 mb-2">Internal Notes</label>
                        <p className="text-[10px] text-blue-400 mb-2 italic">Visible only inside the application - not included in exported documents.</p>
                        <textarea
                            className="w-full p-2.5 bg-blue-50/30 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 rounded-lg text-sm text-foreground focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-shadow"
                            rows={3}
                            placeholder="Internal team comments/reminders..."
                            value={config.internalNotes ?? ""}
                            onChange={e => setConfig({ ...config, internalNotes: e.target.value })}
                        />
                    </div>
                </div>
            </div >
        </div >
    );

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
            <div className="bg-card rounded-xl shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]">
                {/* Header with Steps */}
                <div className="px-6 py-4 border-b border-border bg-muted/50">
                    <div className="flex justify-between items-center mb-4">
                        <div>
                            <h2 className="text-lg font-bold text-foreground">{initialConfig ? 'Edit Board Configuration' : 'Add New Board'}</h2>
                            <p className="text-xs text-muted-foreground">Board Pre-Selection Wizard</p>
                        </div>
                        <button onClick={onClose} className="text-muted-foreground hover:text-muted-foreground transition-colors">
                            <X size={20} />
                        </button>
                    </div>

                    {/* Progress Steps */}
                    <div className="flex items-center gap-2 text-sm font-medium">
                        <button
                            onClick={() => setStep(1)}
                            className={cn("flex items-center gap-2 px-3 py-1.5 rounded-full transition-colors", step === 1 ? "bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300" : "text-muted-foreground hover:bg-muted")}
                        >
                            <div className="w-5 h-5 rounded-full bg-current flex items-center justify-center text-[10px] text-white font-bold">1</div>
                            Basics
                        </button>
                        <div className="h-px w-8 bg-gray-300"></div>
                        <button
                            onClick={() => { if (step === 1 && !canProceed()) return; setStep(2); }}
                            className={cn("flex items-center gap-2 px-3 py-1.5 rounded-full transition-colors", step === 2 ? "bg-green-100 dark:bg-emerald-950/60 text-green-700 dark:text-emerald-300" : "text-muted-foreground hover:bg-muted")}
                        >
                            <div className="w-5 h-5 rounded-full bg-current flex items-center justify-center text-[10px] text-white font-bold">2</div>
                            Functional
                        </button>
                        <div className="h-px w-8 bg-gray-300"></div>
                        <button
                            onClick={() => { if ((step === 1 || step === 2) && !canProceed()) return; setStep(3); }}
                            className={cn("flex items-center gap-2 px-3 py-1.5 rounded-full transition-colors", step === 3 ? "bg-orange-100 text-orange-700" : "text-muted-foreground hover:bg-muted")}
                        >
                            <div className="w-5 h-5 rounded-full bg-current flex items-center justify-center text-[10px] text-white font-bold">3</div>
                            Construction
                        </button>
                    </div>
                </div>

                {/* Body */}
                <div className="p-6 overflow-y-auto flex-1">
                    {step === 1 && renderStep1()}
                    {step === 2 && renderStep3()}
                    {step === 3 && renderStep2()}
                </div>

                {/* Error Banner */}
                {validationError && (
                    <div className="px-6 pb-4 animate-in slide-in-from-bottom-2">
                        <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 rounded-lg flex items-center gap-2 text-red-700 dark:text-red-300 text-sm">
                            <AlertCircle size={16} />
                            {validationError}
                        </div>
                    </div>
                )}

                {/* Footer */}
                <div className="px-6 py-4 bg-muted/50 border-t border-border flex justify-between items-center">
                    <div>
                        {step > 1 && (
                            <button
                                onClick={handleBack}
                                className="px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-muted rounded-lg transition-colors flex items-center gap-2"
                            >
                                <ArrowLeft size={16} /> Back
                            </button>
                        )}
                    </div>

                    <div className="flex gap-3">
                        <button
                            onClick={onClose}
                            className="px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-muted rounded-lg transition-colors"
                        >
                            Cancel
                        </button>

                        {step < 3 ? (
                            <button
                                onClick={handleNext}
                                disabled={!canProceed()}
                                className={cn(
                                    "px-6 py-2 text-sm font-bold text-white rounded-lg shadow-sm transition-all flex items-center gap-2",
                                    canProceed()
                                        ? "bg-blue-600 hover:bg-blue-700"
                                        : "bg-gray-400 cursor-not-allowed opacity-70"
                                )}
                            >
                                Next Step <ArrowRight size={16} />
                            </button>
                        ) : (
                            <button
                                onClick={handleConfirm}
                                disabled={!canProceed()}
                                className={cn(
                                    "px-6 py-2 text-sm font-bold text-white rounded-lg shadow-sm transition-all flex items-center gap-2",
                                    canProceed()
                                        ? "bg-green-600 hover:bg-green-700"
                                        : "bg-gray-400 cursor-not-allowed opacity-70"
                                )}
                            >
                                <Check size={16} />
                                {initialConfig ? 'Save Changes' : 'Create Board'}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

