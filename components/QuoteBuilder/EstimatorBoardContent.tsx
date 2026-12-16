import React, { useMemo, useState, useEffect } from 'react';
import { RefreshPricesDialog } from './RefreshPricesDialog';
import { Item, useQuote } from '@/context/QuoteContext';
import { Search, ChevronUp, ChevronDown, ChevronRight, X, Info, Trash2, Minus, Plus, FileText, FileSpreadsheet, Clock, RefreshCw } from 'lucide-react';
import { formatCurrency } from '@/lib/utils';
import { computeBusbarPrice } from '@/utils/pricing/copperPricing';
import ManualItemForm from './ManualItemForm';
import BoardSummary from './BoardSummary';
import BoardComposition from './BoardComposition';
import { ItemBadges } from './ItemBadges';
import { ViewModeToggle } from './ViewModeToggle';
import { ExportBomDropdown } from './ExportBomDropdown';
import { BoardMoreActions } from './BoardMoreActions';

export interface TreeNode {
    name: string;
    path: string;
    items: Item[];
    children: Record<string, TreeNode>;
    totalCost: number;
    totalLabour: number;
    totalItems: number;
}

const calculateItemCost = (item: Item, copperPricePerKg: number) => {
    const qty = Number(item.quantity) || 0;
    if (item.totalCopperWeightKgPerMeter && item.isCopperPriced) {
        return (item.totalCopperWeightKgPerMeter * copperPricePerKg) * qty;
    }
    return (Number(item.unitPrice) || 0) * qty;
};

const nodeHasMatch = (node: TreeNode, matches: string[]): boolean => {
    if (node.items.some(i => matches.includes(i.id))) return true;
    return Object.values(node.children).some(child => nodeHasMatch(child, matches));
};

const ItemRow = ({ item, matches, activeMatchIndex, copperPricePerKg, boardItems, onQuantityChange, onRemoveItem }: any) => {
    const isMatch = matches.includes(item.id);
    const isActiveMatch = matches.length > 0 && matches[activeMatchIndex] === item.id;
    const qty = Number(item.quantity) || 0;
    const cost = calculateItemCost(item, copperPricePerKg);

    return (
        <div 
            id={`estimator-item-${item.id}`}
            className={`group px-6 py-3 flex justify-between items-center text-sm transition-all duration-200 border-l-4 ${
                isActiveMatch ? 'bg-yellow-100/70 border-yellow-500 shadow-sm z-10 relative' : 
                isMatch ? 'bg-yellow-50/40 border-yellow-300' : 
                'border-transparent hover:bg-muted/60'
            }`}
        >
            <div className="flex-1">
                <div className="flex items-center gap-2">
                    <p className="font-semibold text-foreground" title={item.description || item.name}>{item.description || item.name}</p>
                    <ItemBadges 
                        item={item} 
                        boardItems={boardItems} 
                        copperPricePerKg={copperPricePerKg} 
                        showConsolidationBadges={false} 
                    />
                </div>
                {item.description && item.name && item.description !== item.name && (
                    <p className="text-xs text-muted-foreground mt-0.5 font-mono" title={item.name}>{item.name}</p>
                )}
                {item.category === 'Busbar' && item.isCopperPriced && item.totalCopperWeightKgPerMeter ? (
                    <p className="text-[11px] text-muted-foreground mt-1">
                        {qty}m × {formatCurrency(item.totalCopperWeightKgPerMeter * copperPricePerKg)}/m
                    </p>
                ) : item.category === 'Busbar' && !item.isCopperPriced ? (
                    <p className="text-[11px] text-muted-foreground mt-1">
                        {qty} × {formatCurrency(item.unitPrice)}
                    </p>
                ) : null}
            </div>
            <div className={`w-28 flex items-center justify-between rounded mx-4 border transition-colors ${
                isMatch ? 'bg-card border-yellow-200' : 'bg-card border-border'
            } overflow-hidden shadow-sm`}>
                <button 
                    onClick={() => onQuantityChange && onQuantityChange(item.id, Math.max(0, qty - 1))}
                    disabled={!onQuantityChange || qty === 0}
                    className="p-1.5 text-muted-foreground enabled:hover:text-foreground enabled:hover:bg-muted disabled:opacity-40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring transition-colors"
                >
                    <Minus size={12} />
                </button>
                <input 
                    type="number"
                    value={qty}
                    onChange={(e) => {
                        const val = parseInt(e.target.value);
                        if (!isNaN(val) && onQuantityChange) {
                            onQuantityChange(item.id, val);
                        }
                    }}
                    className={`w-10 text-center text-xs font-semibold bg-transparent focus-visible:outline-2 focus-visible:outline-ring appearance-none hide-number-spinners ${
                        isMatch ? 'text-yellow-800' : 'text-foreground/85'
                    }`}
                />
                <button 
                    onClick={() => onQuantityChange && onQuantityChange(item.id, qty + 1)}
                    disabled={!onQuantityChange}
                    className="p-1.5 text-muted-foreground enabled:hover:text-foreground enabled:hover:bg-muted disabled:opacity-40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring transition-colors"
                >
                    <Plus size={12} />
                </button>
            </div>
            <div className={`w-28 text-right font-medium ${
                isMatch ? 'text-yellow-900' : 'text-foreground'
            }`}>
                <div>{formatCurrency(cost)}</div>
                {item.labourHours > 0 && (
                    <div 
                        className="text-muted-foreground cursor-help flex items-center justify-end gap-1 mt-0.5"
                        title={`${item.quantity} × ${item.labourHours}hr = ${(qty * item.labourHours).toFixed(1).replace(/\.0$/, '')} hrs`}
                    >
                        <span className="text-[10px] font-medium">{(qty * item.labourHours).toFixed(1).replace(/\.0$/, '')}h</span>
                        <Clock size={12} />
                    </div>
                )}
            </div>
            {onRemoveItem ? (
                <div className="w-8 flex justify-end ml-2 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button 
                        onClick={() => onRemoveItem(item.id)}
                        className="p-1.5 text-muted-foreground hover:text-red-500 hover:bg-red-50 dark:bg-red-950/40 rounded transition-colors"
                        title="Remove Item"
                    >
                        <Trash2 size={14} />
                    </button>
                </div>
            ) : (
                <div className="w-8 ml-2"></div>
            )}
        </div>
    );
};

const TreeNodeView = ({ node, depth, group, matches, activeMatchIndex, searchQuery, copperPricePerKg, boardItems, onQuantityChange, onRemoveItem }: any) => {
    const [isExpanded, setIsExpanded] = useState(true);

    if (node.path === 'root') {
        return (
            <>
                {Object.values(node.children).map((child: any) => (
                    <TreeNodeView key={child.path} node={child} depth={0} group={group} matches={matches} activeMatchIndex={activeMatchIndex} searchQuery={searchQuery} copperPricePerKg={copperPricePerKg} boardItems={boardItems} onQuantityChange={onQuantityChange} onRemoveItem={onRemoveItem} />
                ))}
                {node.items.map((item: any) => (
                    <ItemRow key={item.id} item={item} matches={matches} activeMatchIndex={activeMatchIndex} copperPricePerKg={copperPricePerKg} boardItems={boardItems} onQuantityChange={onQuantityChange} onRemoveItem={onRemoveItem} />
                ))}
            </>
        );
    }

    const hasMatch = matches.length > 0 && nodeHasMatch(node, matches);
    const effectivelyExpanded = isExpanded || (searchQuery.trim() !== '' && hasMatch);

    return (
        <div className="flex flex-col border-b border-border last:border-0">
            <div 
                className={`py-2 px-6 flex justify-between items-center cursor-pointer hover:bg-muted/60 transition-colors bg-muted/50 border-l-[3px] border-l-primary-border`}
                style={{ paddingLeft: `${Math.max(1.5, depth * 1.5)}rem` }}
                onClick={() => setIsExpanded(!isExpanded)}
            >
                <div className="flex items-center gap-2">
                    {effectivelyExpanded ? <ChevronDown size={14} className="text-muted-foreground" /> : <ChevronRight size={14} className="text-muted-foreground" />}
                    <span className="font-semibold text-xs text-foreground/85">{node.name}</span>
                </div>
                <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
                    <span>{node.totalItems} Items</span>
                    {node.totalLabour > 0 && <span>{node.totalLabour % 1 === 0 ? node.totalLabour : node.totalLabour.toFixed(1)}h Labour</span>}
                    <span className="font-semibold">{formatCurrency(node.totalCost)} Material</span>
                </div>
            </div>
            {effectivelyExpanded && (
                <div className="flex flex-col border-l border-border ml-4">
                    {Object.values(node.children).map((child: any) => (
                        <TreeNodeView key={child.path} node={child} depth={depth + 1} group={group} matches={matches} activeMatchIndex={activeMatchIndex} searchQuery={searchQuery} copperPricePerKg={copperPricePerKg} boardItems={boardItems} onQuantityChange={onQuantityChange} onRemoveItem={onRemoveItem} />
                    ))}
                    {node.items.map((item: any) => (
                        <ItemRow key={item.id} item={item} matches={matches} activeMatchIndex={activeMatchIndex} copperPricePerKg={copperPricePerKg} boardItems={boardItems} onQuantityChange={onQuantityChange} onRemoveItem={onRemoveItem} />
                    ))}
                </div>
            )}
        </div>
    );
};

import type { PresentationMode } from '@/lib/guided-estimator';

interface EstimatorBoardContentProps {
    items: Item[];
    setPresentationMode?: (mode: PresentationMode) => void;
    onQuantityChange?: (itemId: string, newQty: number) => void;
    onRemoveItem?: (itemId: string) => void;
    onAddItems?: (category?: 'Basics' | 'Switchboard' | 'Busbar', l1?: string, l2?: string, l3?: string) => void;
    boardId?: string;
    onOpenDocxDescription?: () => void;
}

type EstimatorGroup = 'Basic' | 'Switchgears' | 'Switches' | 'Busbars' | 'Misc';

const GROUP_ORDER: EstimatorGroup[] = ['Basic', 'Switchgears', 'Switches', 'Busbars', 'Misc'];

function getEstimatorGroup(item: Item): EstimatorGroup {
    if (item.category === 'Basics') return 'Basic';
    if (item.category === 'Busbar') return 'Busbars';
    if (item.category === 'Other') return 'Misc';

    if (item.category === 'Switchboard') {
        const sub = item.subcategory || '';
        if (sub.includes('Circuit Breakers') || sub.includes('ACB') || sub.includes('ATS')) return 'Switchgears';
        if (sub.includes('Switches')) return 'Switches';
        return 'Misc';
    }
    
    return 'Misc';
}

export default function EstimatorBoardContent({ items, setPresentationMode, onQuantityChange, onRemoveItem, onAddItems, boardId, onOpenDocxDescription }: EstimatorBoardContentProps) {
    const { overrides, quoteSnapshot, globalSettings, addItemToBoard, quoteId, boards } = useQuote();
    const copperPricePerKg = overrides?.overrideCopperPricePerKg ?? quoteSnapshot?.copperPricePerKg ?? globalSettings?.copperPricePerKg ?? 0;
    const selectedBoard = boards.find(b => b.id === boardId);

    const [showManualForm, setShowManualForm] = useState(false);
    const [refreshOpen, setRefreshOpen] = useState(false);
    const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});

    const toggleSection = (group: string) => {
        setCollapsedSections(prev => ({ ...prev, [group]: !prev[group] }));
    };

    const expandAll = () => setCollapsedSections({});
    const collapseAll = () => {
        const all: Record<string, boolean> = {};
        GROUP_ORDER.forEach(g => all[g] = true);
        setCollapsedSections(all);
    };

    const getItemCost = (item: Item) => calculateItemCost(item, copperPricePerKg);

    // Group items, build trees, and calculate costs
    const { groupedItems, groupTrees, groupCosts, groupLabourHours, totalMaterialCost } = useMemo(() => {
        const groups: Record<EstimatorGroup, Item[]> = {
            'Basic': [], 'Switchgears': [], 'Switches': [], 'Busbars': [], 'Misc': []
        };
        const trees: Record<EstimatorGroup, TreeNode> = {
            'Basic': { name: 'root', path: 'root', items: [], children: {}, totalCost: 0, totalLabour: 0, totalItems: 0 },
            'Switchgears': { name: 'root', path: 'root', items: [], children: {}, totalCost: 0, totalLabour: 0, totalItems: 0 },
            'Switches': { name: 'root', path: 'root', items: [], children: {}, totalCost: 0, totalLabour: 0, totalItems: 0 },
            'Busbars': { name: 'root', path: 'root', items: [], children: {}, totalCost: 0, totalLabour: 0, totalItems: 0 },
            'Misc': { name: 'root', path: 'root', items: [], children: {}, totalCost: 0, totalLabour: 0, totalItems: 0 }
        };
        const costs: Record<EstimatorGroup, number> = {
            'Basic': 0, 'Switchgears': 0, 'Switches': 0, 'Busbars': 0, 'Misc': 0
        };
        const labourHours: Record<EstimatorGroup, number> = {
            'Basic': 0, 'Switchgears': 0, 'Switches': 0, 'Busbars': 0, 'Misc': 0
        };
        let totalCost = 0;
        
        items.forEach(item => {
            const group = getEstimatorGroup(item);
            groups[group].push(item);
            
            const cost = calculateItemCost(item, copperPricePerKg);
            const itemLabourHours = (Number(item.labourHours) || 0) * (Number(item.quantity) || 0);
            const isPriceAdj = item.subcategory === 'Price Adjustment';
            
            if (!isPriceAdj) {
                costs[group] += cost;
                totalCost += cost;
                labourHours[group] += itemLabourHours;
            }

            // Build Tree
            let current = trees[group];
            const parts = item.subcategory ? item.subcategory.split(' > ').map((p: string) => p.trim()).filter(Boolean) : [];
            for (let i = 0; i < parts.length; i++) {
                const part = parts[i];
                const path = parts.slice(0, i + 1).join(' > ');
                if (!current.children[part]) {
                    current.children[part] = {
                        name: part,
                        path: path,
                        items: [],
                        children: {},
                        totalCost: 0,
                        totalLabour: 0,
                        totalItems: 0
                    };
                }
                current = current.children[part];
                if (!isPriceAdj) {
                    current.totalCost += cost;
                    current.totalLabour += itemLabourHours;
                }
                current.totalItems += 1;
            }
            current.items.push(item);

            if (!isPriceAdj) {
                trees[group].totalCost += cost;
                trees[group].totalLabour += itemLabourHours;
            }
            trees[group].totalItems += 1;
        });
        
        return { groupedItems: groups, groupTrees: trees, groupCosts: costs, groupLabourHours: labourHours, totalMaterialCost: totalCost };
    }, [items, copperPricePerKg]);

    // --- SEARCH STATE ---
    const [searchQuery, setSearchQuery] = useState('');
    const [activeMatchIndex, setActiveMatchIndex] = useState(0);

    // Derived matches
    const matches = useMemo(() => {
        if (!searchQuery.trim()) return [];
        const q = searchQuery.toLowerCase();
        
        const matchedIds: string[] = [];
        
        GROUP_ORDER.forEach(group => {
            if (groupedItems[group]) {
                groupedItems[group].forEach(item => {
                    const nameMatch = item.name?.toLowerCase().includes(q);
                    const descMatch = item.description?.toLowerCase().includes(q);
                    const subcatMatch = item.subcategory?.toLowerCase().includes(q);
                    const anyItem = item as any;
                    const brandMatch = anyItem.brand?.toLowerCase().includes(q);
                    
                    if (nameMatch || descMatch || brandMatch || subcatMatch) {
                        matchedIds.push(item.id);
                    }
                });
            }
        });
        
        return matchedIds;
    }, [searchQuery, groupedItems]);

    const jumpToMatch = (index: number) => {
        if (matches.length === 0) return;
        let newIndex = index;
        if (newIndex < 0) newIndex = matches.length - 1;
        if (newIndex >= matches.length) newIndex = 0;
        
        setActiveMatchIndex(newIndex);
        
        const matchId = matches[newIndex];
        const el = document.getElementById(`estimator-item-${matchId}`);
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    };

    useEffect(() => {
        setActiveMatchIndex(0);
        if (searchQuery.trim() && matches.length > 0) {
            const timer = setTimeout(() => {
                const el = document.getElementById(`estimator-item-${matches[0]}`);
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 50);
            return () => clearTimeout(timer);
        }
    }, [searchQuery]);

    // Active groups
    const activeGroups = GROUP_ORDER;

    const scrollToSection = (group: string) => {
        setCollapsedSections(prev => ({ ...prev, [group]: false }));
        setTimeout(() => {
            const el = document.getElementById(`estimator-section-${group}`);
            if (el) {
                el.scrollIntoView({ behavior: 'smooth' });
            }
        }, 50);
    };

    const [activeTab, setActiveTab] = useState<string>(activeGroups[0] || '');

    useEffect(() => {
        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        setActiveTab(entry.target.id.replace('estimator-section-', ''));
                    }
                });
            },
            { rootMargin: '-100px 0px -60% 0px' }
        );

        activeGroups.forEach(group => {
            const el = document.getElementById(`estimator-section-${group}`);
            if (el) observer.observe(el);
        });

        return () => observer.disconnect();
    }, [activeGroups]);

    const handleAddClick = (group: EstimatorGroup) => {
        if (!onAddItems) return;
        switch(group) {
            case 'Basic': onAddItems('Basics'); break;
            case 'Switchgears': onAddItems('Switchboard', 'Circuit Breakers'); break;
            case 'Switches': onAddItems('Switchboard', 'Switches'); break;
            case 'Busbars': onAddItems('Busbar'); break;
            case 'Misc': onAddItems('Switchboard', 'Miscellaneous'); break;
        }
    };

    return (
        <div className="flex flex-col h-full bg-muted/50 overflow-hidden relative">
            {/* Header */}
            <div className="px-6 py-3 border-b border-border bg-muted/50 flex justify-between items-center z-20 gap-4">
                <div className="flex items-center gap-3 shrink-0">
                    <h3 className="text-sm font-bold text-foreground">{selectedBoard ? selectedBoard.name : 'Estimator View'}</h3>
                    <span className="text-[10px] font-bold text-muted-foreground bg-muted px-2 py-0.5 rounded-full">{items.length} Total Items</span>
                </div>

                {/* Search Bar */}
                <div className="flex-1 max-w-xs mx-auto flex items-center gap-2">
                    <div className="relative flex-1">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                            <Search size={14} className="text-muted-foreground" />
                        </div>
                        <input
                            type="text"
                            placeholder="Search part number, description..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') jumpToMatch(activeMatchIndex + 1);
                            }}
                            className="w-full pl-9 pr-8 py-1.5 text-sm border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent transition-all"
                        />
                        {searchQuery && (
                            <button
                                onClick={() => setSearchQuery('')}
                                className="absolute inset-y-0 right-0 pr-2 flex items-center text-muted-foreground hover:text-muted-foreground"
                            >
                                <X size={14} />
                            </button>
                        )}
                    </div>
                    
                    {searchQuery && (
                        <div className="flex items-center gap-2 shrink-0 bg-card border border-border rounded-lg px-2 py-1 shadow-sm">
                            <span className="text-xs font-medium text-muted-foreground min-w-[70px] text-center">
                                {matches.length > 0 ? `${activeMatchIndex + 1} of ${matches.length}` : '0 matches'}
                            </span>
                            <div className="flex items-center border-l border-border pl-2 gap-1">
                                <button 
                                    onClick={() => jumpToMatch(activeMatchIndex - 1)}
                                    disabled={matches.length === 0}
                                    className="p-1 text-muted-foreground hover:text-foreground hover:bg-muted rounded disabled:opacity-50 transition-colors"
                                >
                                    <ChevronUp size={14} />
                                </button>
                                <button 
                                    onClick={() => jumpToMatch(activeMatchIndex + 1)}
                                    disabled={matches.length === 0}
                                    className="p-1 text-muted-foreground hover:text-foreground hover:bg-muted rounded disabled:opacity-50 transition-colors"
                                >
                                    <ChevronDown size={14} />
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                {/* Expand / Collapse All Controls */}
                <div className="flex items-center gap-2 border-l border-border pl-4 ml-2 shrink-0">
                    <button onClick={expandAll} className="text-xs font-medium text-primary-emphasis hover:text-primary-emphasis transition-colors">Expand All</button>
                    <span className="text-gray-300">|</span>
                    <button onClick={collapseAll} className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors">Collapse All</button>
                </div>

                <div className="flex items-center gap-4 shrink-0 pl-2">
                    {/* Export BOM and Refresh */}
                    {selectedBoard && (
                        <>
                            <ExportBomDropdown quoteId={quoteId} boardId={selectedBoard.id} />
                            <BoardMoreActions 
                                onOpenDocxDescription={onOpenDocxDescription} 
                                onRefreshPrices={() => setRefreshOpen(true)}
                            />
                            <RefreshPricesDialog boardId={selectedBoard.id} open={refreshOpen} onClose={() => setRefreshOpen(false)}
                                onApplied={() => window.location.reload()} />
                        </>
                    )}

                    {setPresentationMode && (
                        <ViewModeToggle 
                            presentationMode="estimator" 
                            setPresentationMode={setPresentationMode} 
                        />
                    )}
                </div>
            </div>
            
            <BoardComposition 
                items={items} 
                leftHeaderContent={<BoardSummary />} 
            />

            {/* Scrollable Content Area */}
            <div className="flex-1 overflow-y-auto p-6 scroll-smooth">
                <div className="space-y-6 pb-12 max-w-5xl mx-auto">

                    {/* Grouped Sections */}
                    {activeGroups.map(group => {
                        const groupHasSearchMatch = matches.some(matchId => groupedItems[group].some(item => item.id === matchId));
                        const isCollapsed = collapsedSections[group] && (!searchQuery.trim() || !groupHasSearchMatch);

                        return (
                        <div 
                            key={group} 
                            id={`estimator-section-${group}`}
                            className="bg-card border border-border rounded-lg shadow-sm overflow-hidden scroll-mt-24 flex flex-col"
                        >
                            <div 
                                className="bg-muted/50 px-6 py-3 border-b border-border font-bold text-foreground flex justify-between items-center cursor-pointer hover:bg-muted transition-colors"
                                onClick={() => toggleSection(group)}
                            >
                                <div className="flex items-center gap-3">
                                    {isCollapsed ? <ChevronRight size={18} className="text-muted-foreground" /> : <ChevronDown size={18} className="text-muted-foreground" />}
                                    <span>{group}</span>
                                    <span className="text-xs font-normal text-muted-foreground bg-card px-2 py-0.5 rounded shadow-sm border border-border">{groupedItems[group].length} Items</span>
                                </div>
                                <div className="flex items-center gap-3 text-sm text-foreground/85">
                                    <span className="font-medium text-muted-foreground">
                                        {groupLabourHours[group] % 1 === 0 ? groupLabourHours[group] : groupLabourHours[group].toFixed(1)}h Labour
                                    </span>
                                    <span className="text-gray-300">|</span>
                                    <span className="font-bold">{formatCurrency(groupCosts[group])} Material</span>
                                </div>
                            </div>
                            
                            {!isCollapsed && (
                                <>
                                {groupedItems[group].length > 0 ? (
                                <div className="divide-y divide-border">
                                    <TreeNodeView 
                                        node={groupTrees[group]} 
                                        depth={0} 
                                        group={group} 
                                        matches={matches} 
                                        activeMatchIndex={activeMatchIndex} 
                                        searchQuery={searchQuery} 
                                        copperPricePerKg={copperPricePerKg} 
                                        boardItems={items} 
                                        onQuantityChange={onQuantityChange} 
                                        onRemoveItem={onRemoveItem} 
                                    />
                                </div>
                            ) : (
                                <div className="py-6 text-center text-xs text-muted-foreground italic bg-card">
                                    No items in this section.
                                </div>
                            )}

                            {/* Add Item Area */}
                            {group === 'Misc' ? (
                                <div className="p-4 border-t border-border bg-muted/50 flex flex-col gap-3 mt-auto">
                                    <div className="flex gap-3">
                                        <button 
                                            onClick={() => handleAddClick(group)} 
                                            className="flex-1 py-2.5 border-2 border-dashed border-border rounded-lg text-muted-foreground hover:text-primary-emphasis dark:text-primary-emphasis hover:border-primary-border hover:bg-card transition-all text-sm font-medium flex items-center justify-center gap-2"
                                        >
                                            <Plus size={16} /> Add Catalog Item
                                        </button>
                                        <button 
                                            onClick={() => setShowManualForm(!showManualForm)} 
                                            className="flex-1 py-2.5 border-2 border-dashed border-border rounded-lg text-muted-foreground hover:text-purple-600 hover:border-purple-300 hover:bg-card transition-all text-sm font-medium flex items-center justify-center gap-2"
                                        >
                                            <Plus size={16} /> Add Manual Item
                                        </button>
                                    </div>
                                    
                                    {showManualForm && boardId && (
                                        <div className="bg-card p-4 border rounded-lg shadow-sm animate-in fade-in slide-in-from-top-4">
                                            <ManualItemForm
                                                onSave={async (data) => {
                                                    await addItemToBoard(boardId, {
                                                        category: 'Other',
                                                        name: data.partNumber || data.description,
                                                        description: data.description,
                                                        unitPrice: data.unitPrice,
                                                        labourHours: data.labourHours,
                                                        quantity: data.quantity,
                                                        partNumber: data.partNumber || null,
                                                        subcategory: data.type === 'Price Adjustment' ? 'Price Adjustment' : undefined
                                                    });
                                                    setShowManualForm(false);
                                                }}
                                                onCancel={() => setShowManualForm(false)}
                                            />
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <div className="p-4 border-t border-border bg-muted/50 mt-auto">
                                    <button 
                                        onClick={() => handleAddClick(group)} 
                                        className="w-full py-2.5 border-2 border-dashed border-border rounded-lg text-muted-foreground hover:text-primary-emphasis dark:text-primary-emphasis hover:border-primary-border hover:bg-card transition-all text-sm font-medium flex items-center justify-center gap-2"
                                    >
                                        <Plus size={16} /> Add {group === 'Basic' ? 'Basic Item' : group.slice(0, -1)}
                                    </button>
                                </div>
                            )}
                            </>
                            )}
                        </div>
                    )})}

                </div>
            </div>

            {/* Bottom Tab Navigation (Excel Style) */}
            {activeGroups.length > 0 && (
                <div className="shrink-0 bg-muted border-t border-input flex overflow-x-auto px-2 pt-1.5 hide-scrollbar relative z-20">
                    {activeGroups.map(group => (
                        <button
                            key={group}
                            onClick={() => scrollToSection(group)}
                            className={`px-4 py-2 text-xs font-semibold whitespace-nowrap transition-all flex gap-2 items-center border border-b-0 rounded-t-md mx-0.5 ${
                                activeTab === group
                                    ? 'text-primary-emphasis bg-card border-input shadow-[0_-2px_0_0_#2563eb]'
                                    : 'text-muted-foreground bg-[#e5e7eb] border-transparent hover:bg-gray-300 hover:text-foreground'
                            }`}
                        >
                            {group} 
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                                activeTab === group ? 'bg-primary-tint text-primary-emphasis' : 'bg-card/60 text-muted-foreground'
                            }`}>{groupedItems[group].length}</span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
