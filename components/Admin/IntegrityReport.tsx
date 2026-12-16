'use client';

import { useState, useEffect } from 'react';
import { Loader2, AlertTriangle, CheckCircle, AlertOctagon, RefreshCw } from 'lucide-react';

interface IntegrityIssue {
    type: 'MISSING_CODE' | 'DUPLICATE_CODE' | 'ZERO_PRICE' | 'MISSING_CATEGORY';
    severity: 'critical' | 'warning';
    message: string;
    details?: string;
    count: number;
    items?: any[];
}

interface CrossCheck {
    rows: { parent: string; accessory: string; rule: string | null; status: 'confirmed' | 'not-confirmed' | 'manufacturer-only'; manufacturerKind: string | null }[];
    counts: { confirmed: number; notConfirmed: number; manufacturerOnly: number };
    note: string;
}

const crossCheckListLimit = 25;

function ManufacturerRelationships({ data }: { data: CrossCheck }) {
    const groups = [
        { status: 'not-confirmed' as const, title: 'Automation pairs the manufacturer does not list', count: data.counts.notConfirmed },
        { status: 'manufacturer-only' as const, title: 'Manufacturer pairs with no automation rule', count: data.counts.manufacturerOnly },
    ];
    return (
        <div className="mt-6 border-t border-border pt-4">
            <h4 className="text-sm font-semibold text-foreground">Manufacturer relationships</h4>
            <p className="text-xs text-muted-foreground mb-2">{data.counts.confirmed} automation pairs confirmed by the manufacturer. Automation rules are never changed here.</p>
            {groups.map(group => {
                const rows = data.rows.filter(row => row.status === group.status);
                return (
                    <details key={group.status} className="mb-1 text-xs" open={false}>
                        <summary className="cursor-pointer py-1 text-foreground/85">{group.title}: <span className="tabular-nums font-medium">{group.count}</span></summary>
                        <ul className="ml-4 list-disc font-mono text-muted-foreground">
                            {rows.slice(0, crossCheckListLimit).map(row => (
                                <li key={row.parent + '>' + row.accessory}>{row.parent} → {row.accessory}{row.rule ? ` (${row.rule})` : ''}{row.manufacturerKind ? ` [${row.manufacturerKind}]` : ''}</li>
                            ))}
                            {rows.length > crossCheckListLimit && <li>and {rows.length - crossCheckListLimit} more</li>}
                            {rows.length === 0 && <li>None</li>}
                        </ul>
                    </details>
                );
            })}
            <p className="text-xs text-muted-foreground mt-1">{data.note}</p>
        </div>
    );
}

export default function IntegrityReport() {
    const [loading, setLoading] = useState(false);
    const [issues, setIssues] = useState<IntegrityIssue[]>([]);
    const [lastRun, setLastRun] = useState<Date | null>(null);
    const [crossCheck, setCrossCheck] = useState<CrossCheck | null>(null);

    const checkIntegrity = async () => {
        setLoading(true);
        try {
            // We can re-use the catalog API or just fetch all and process client-side if dataset is small (<5000)
            // Or create a dedicated API. Let's do client-side first as it's simpler for "tiny but powerful".
            // Fetch ALL items.
            const res = await fetch('/api/catalog?take=10000');
            if (!res.ok) throw new Error('Failed to fetch catalogue');

            const items: any[] = await res.json();
            const foundIssues: IntegrityIssue[] = [];

            // 1. Missing Required Codes
            const REQUIRED_CODES = [
                'MISC-SITE-RECONNECTION',
                'MISC-LABELS',
                'MISC-HARDWARE',
                '1A-TIERS', '1B-TIERS-400',
                '1B-BASE',
                '1B-SS-2B', '1B-SS-NO4',
                '1A-50KA',
                'Busbar Insulation'
            ];

            const missingCodes = REQUIRED_CODES.filter(code => !items.find(i => i.partNumber === code));
            if (missingCodes.length > 0) {
                foundIssues.push({
                    type: 'MISSING_CODE',
                    severity: 'critical',
                    message: `Missing ${missingCodes.length} required system codes.`,
                    details: missingCodes.join(', '),
                    count: missingCodes.length
                });
            }

            // 2. Duplicate Part Numbers
            const pnCounts = new Map<string, number>();
            items.forEach(i => {
                if (i.partNumber) {
                    pnCounts.set(i.partNumber, (pnCounts.get(i.partNumber) || 0) + 1);
                }
            });
            const duplicates = Array.from(pnCounts.entries()).filter(([pn, count]) => count > 1);
            if (duplicates.length > 0) {
                foundIssues.push({
                    type: 'DUPLICATE_CODE',
                    severity: 'warning', // Warning because sometimes user intends duplicates? Actually usually bad for unique matching.
                    message: `${duplicates.length} Part Numbers have duplicates.`,
                    details: duplicates.slice(0, 5).map(d => `${d[0]} (${d[1]})`).join(', ') + (duplicates.length > 5 ? '...' : ''),
                    count: duplicates.length
                });
            }

            // 3. Zero Price & Zero Labour (Flag)
            const zeroItems = items.filter(i => i.unitPrice === 0 && i.labourHours === 0 && !i.description.toLowerCase().includes('header'));
            if (zeroItems.length > 0) {
                foundIssues.push({
                    type: 'ZERO_PRICE',
                    severity: 'warning',
                    message: `${zeroItems.length} items have $0 price and 0 labour.`,
                    count: zeroItems.length,
                    items: zeroItems
                });
            }

            // 4. Missing Category
            const uncategorized = items.filter(i => !i.category || !i.subcategory);
            if (uncategorized.length > 0) {
                foundIssues.push({
                    type: 'MISSING_CATEGORY',
                    severity: 'warning',
                    message: `${uncategorized.length} items are missing category or subcategory.`,
                    count: uncategorized.length
                });
            }

            setIssues(foundIssues);
            setLastRun(new Date());

            // Administrators only. Any other response simply leaves this section out.
            const response = await fetch('/api/admin/catalogue/automation-crosscheck', { cache: 'no-store' });
            setCrossCheck(response.status === 403 || !response.ok ? null : await response.json() as CrossCheck);

        } catch (error) {
            console.error('Integrity check failed', error);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="bg-card rounded-xl shadow-sm border border-border overflow-hidden">
            <div className="p-6 border-b border-border flex justify-between items-center bg-muted/50">
                <div>
                    <h3 className="font-semibold text-foreground">Integrity report</h3>
                    <p className="text-xs text-muted-foreground">Run checks to identify data quality issues.</p>
                </div>
                <button
                    onClick={checkIntegrity}
                    disabled={loading}
                    className="flex items-center gap-2 px-3 py-1.5 bg-card border border-border text-foreground/85 rounded-lg text-sm font-medium hover:bg-muted/60 transition-colors disabled:opacity-50"
                >
                    {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                    Run Report
                </button>
            </div>

            <div className="p-6">
                {!lastRun && (
                    <div className="text-center py-8 text-muted-foreground text-sm">
                        Click &quot;Run Report&quot; to scan the catalogue.
                    </div>
                )}

                {lastRun && issues.length === 0 && (
                    <div className="flex flex-col items-center justify-center py-8 text-green-600 gap-2">
                        <CheckCircle size={32} />
                        <span className="font-medium">All checks passed. The catalogue looks healthy.</span>
                    </div>
                )}

                {issues.length > 0 && (
                    <div className="space-y-4">
                        {issues.map((issue, idx) => (
                            <div key={idx} className={`p-4 rounded-lg border flex gap-3 ${issue.severity === 'critical' ? 'bg-red-50 dark:bg-red-950/40 border-red-100 dark:border-red-800/60' : 'bg-yellow-50 border-yellow-100'}`}>
                                <div className={`mt-0.5 ${issue.severity === 'critical' ? 'text-red-600 dark:text-red-300' : 'text-yellow-600'}`}>
                                    {issue.severity === 'critical' ? <AlertOctagon size={20} /> : <AlertTriangle size={20} />}
                                </div>
                                <div>
                                    <h4 className={`text-sm font-bold ${issue.severity === 'critical' ? 'text-red-800 dark:text-red-300' : 'text-yellow-800'}`}>
                                        {issue.message}
                                    </h4>
                                    {issue.details && (
                                        <p className="text-xs text-muted-foreground mt-1 font-mono bg-card/50 p-1 rounded inline-block">
                                            {issue.details}
                                        </p>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
                {lastRun && crossCheck && <ManufacturerRelationships data={crossCheck} />}
            </div>
        </div>
    );
}
