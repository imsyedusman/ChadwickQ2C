'use client';

import React, { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { 
    Briefcase, 
    Layers, 
    Plus, 
    RefreshCw, 
    AlertCircle, 
    CheckCircle2, 
    Copy, 
    Check, 
    Loader2, 
    ArrowLeft, 
    Info, 
    HelpCircle,
    UserCheck,
    Wrench,
    Package
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { formatCurrency, cn } from '@/lib/utils';
import { 
    WorkGuruImportPreviewPayload, 
    ProposedWorkGuruProject 
} from '@/lib/workguru/types';
import WorkGuruQuotePicker from './WorkGuruQuotePicker';
import ProjectCard from './ProjectCard';
import WorkGuruCombobox, { ComboboxOption } from './WorkGuruCombobox';

interface WorkGuruImportViewProps {
    initialQuoteId?: string;
}

export default function WorkGuruImportView({ initialQuoteId }: WorkGuruImportViewProps) {
    const router = useRouter();
    const searchParams = useSearchParams();

    // Active selected quotes
    const [selectedQuoteIds, setSelectedQuoteIds] = useState<string[]>(
        initialQuoteId ? [initialQuoteId] : []
    );

    // Group info
    const [projectGroupNumber, setProjectGroupNumber] = useState('12611');
    const [projectGroupDescription, setProjectGroupDescription] = useState('');
    const [groupProjectManagerName, setGroupProjectManagerName] = useState('');
    const [groupProjectManagerId, setGroupProjectManagerId] = useState<number | undefined>();

    // WorkGuru Metadata
    const [isWorkGuruConnected, setIsWorkGuruConnected] = useState(false);
    const [customerOptions, setCustomerOptions] = useState<ComboboxOption[]>([]);
    const [userOptions, setUserOptions] = useState<ComboboxOption[]>([]);

    // State
    const [isQuotePickerOpen, setIsQuotePickerOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [verifying, setVerifying] = useState(false);
    const [previewData, setPreviewData] = useState<WorkGuruImportPreviewPayload | null>(null);
    const [projectOverrides, setProjectOverrides] = useState<Record<string, Partial<ProposedWorkGuruProject>>>({});
    const [copiedJson, setCopiedJson] = useState(false);

    // Load initial metadata
    useEffect(() => {
        async function loadMetadata() {
            try {
                const res = await fetch('/api/workguru/metadata');
                if (res.ok) {
                    const data = await res.json();
                    setIsWorkGuruConnected(Boolean(data.isConfigured));
                    if (Array.isArray(data.clients)) {
                        setCustomerOptions(data.clients.map((c: any) => ({
                            id: c.id,
                            name: c.name
                        })));
                    }
                    if (Array.isArray(data.users)) {
                        setUserOptions(data.users.map((u: any) => ({
                            id: u.id,
                            name: u.name,
                            subtitle: u.email
                        })));
                    }
                }
            } catch (err) {
                console.warn('Failed to load WorkGuru metadata:', err);
            }
        }
        loadMetadata();
    }, []);

    // On mount or when quote query changes, set initial quotes
    useEffect(() => {
        const queryQuoteId = searchParams?.get('quoteId');
        if (queryQuoteId && !selectedQuoteIds.includes(queryQuoteId)) {
            setSelectedQuoteIds([queryQuoteId]);
        }
    }, [searchParams]);

    // Fetch preview whenever quotes or group number changes
    useEffect(() => {
        if (selectedQuoteIds.length > 0) {
            fetchPreview();
        } else {
            setPreviewData(null);
        }
    }, [selectedQuoteIds, projectGroupNumber]);

    const fetchPreview = async (overrides = projectOverrides) => {
        if (selectedQuoteIds.length === 0) return;
        setLoading(true);

        try {
            const res = await fetch('/api/workguru/preview', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    quoteIds: selectedQuoteIds,
                    projectGroupNumber,
                    projectGroupDescription,
                    projectOverrides: overrides
                })
            });

            const data = await res.json();
            if (data.success && data.preview) {
                setPreviewData(data.preview);
                setIsWorkGuruConnected(data.preview.metadata?.isWorkGuruConnected ?? isWorkGuruConnected);
            } else {
                toast.error(data.error || 'Failed to generate preview');
            }
        } catch (error) {
            console.error('Error generating preview:', error);
            toast.error('Network error generating WorkGuru preview');
        } finally {
            setLoading(false);
        }
    };

    const handleProjectUpdate = (boardId: string, diff: Partial<ProposedWorkGuruProject>) => {
        const nextOverrides = {
            ...projectOverrides,
            [boardId]: {
                ...(projectOverrides[boardId] || {}),
                ...diff
            }
        };
        setProjectOverrides(nextOverrides);

        // Optimistically update previewData locally
        if (previewData) {
            const nextProjects = previewData.projects.map(p => {
                if (p.boardId === boardId) {
                    return { ...p, ...diff };
                }
                return p;
            });
            setPreviewData({
                ...previewData,
                projects: nextProjects
            });
        }
    };

    const handleAutoNumber = () => {
        if (!previewData || !projectGroupNumber.trim()) return;

        const nextOverrides: Record<string, Partial<ProposedWorkGuruProject>> = { ...projectOverrides };
        previewData.projects.forEach((p, idx) => {
            const suffix = String(idx + 1).padStart(2, '0');
            const autoNumber = `${projectGroupNumber.trim()}-${suffix}`;
            nextOverrides[p.boardId] = {
                ...(nextOverrides[p.boardId] || {}),
                projectNumber: autoNumber
            };
        });

        setProjectOverrides(nextOverrides);
        fetchPreview(nextOverrides);
        toast.success(`Numbered ${previewData.projects.length} projects sequentially`);
    };

    const handleApplyGroupManagerToAll = () => {
        if (!groupProjectManagerName) {
            toast.error('Please select a project manager in the group section first');
            return;
        }

        if (!previewData || previewData.projects.length === 0) return;

        const nextOverrides: Record<string, Partial<ProposedWorkGuruProject>> = { ...projectOverrides };
        previewData.projects.forEach(p => {
            nextOverrides[p.boardId] = {
                ...(nextOverrides[p.boardId] || {}),
                projectManagerName: groupProjectManagerName,
                projectManagerId: groupProjectManagerId
            };
        });

        setProjectOverrides(nextOverrides);
        fetchPreview(nextOverrides);
        toast.success(`Assigned ${groupProjectManagerName} to all ${previewData.projects.length} projects`);
    };

    const handleCheckProjects = async () => {
        if (!previewData) return;
        setVerifying(true);

        try {
            const res = await fetch('/api/workguru/verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    projectGroupNumber,
                    projectNumbers: previewData.projects.map(p => p.projectNumber)
                })
            });

            const data = await res.json();
            if (data.success && data.verification) {
                const status = data.verification.status;
                if (status === 'VERIFIED') {
                    toast.success(data.verification.message || 'All project numbers verified in WorkGuru');
                } else if (status === 'FAILED') {
                    toast.error(data.verification.message || 'Conflicting project numbers found in WorkGuru');
                } else {
                    toast.info(data.verification.message || 'WorkGuru duplicate check complete');
                }

                // Update verification status in state
                setPreviewData({
                    ...previewData,
                    validation: {
                        ...previewData.validation,
                        apiVerificationStatus: data.verification.status,
                        apiVerificationMessage: data.verification.message
                    }
                });
            } else {
                toast.error('Could not verify with WorkGuru');
            }
        } catch (err) {
            toast.error('Network error during project check');
        } finally {
            setVerifying(false);
        }
    };

    const handleCopyJson = () => {
        if (!previewData) return;
        navigator.clipboard.writeText(JSON.stringify(previewData, null, 2));
        setCopiedJson(true);
        toast.success('Preview payload copied to clipboard');
        setTimeout(() => setCopiedJson(false), 2000);
    };

    return (
        <div className="q2c-projects min-h-[calc(100vh-64px)] bg-muted/50 pb-20 font-sans">
            {/* Top Navigation Header */}
            <div className="bg-card border-b border-border sticky top-16 z-30 shadow-xs">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <button
                                onClick={() => router.back()}
                                className="p-1.5 -ml-1 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
                                title="Go Back"
                                aria-label="Go Back"
                            >
                                <ArrowLeft size={18} />
                            </button>

                            <img 
                                src="/workguru-logo.png" 
                                alt="WorkGuru" 
                                className="h-7 w-auto object-contain flex-shrink-0" 
                            />

                            <div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <h1 className="text-lg font-bold text-foreground tracking-tight">
                                        WorkGuru Project Preview
                                    </h1>
                                    <Badge
                                        variant="outline"
                                        className="text-[11px] font-medium px-2 py-0.5 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/60"
                                    >
                                        Preview Only
                                    </Badge>
                                    <Badge
                                        variant="outline"
                                        className={cn(
                                            "text-[11px] font-medium px-2 py-0.5 flex items-center gap-1.5",
                                            isWorkGuruConnected 
                                                ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60" 
                                                : "bg-muted text-muted-foreground border-border"
                                        )}
                                    >
                                        <span className={cn(
                                            "w-1.5 h-1.5 rounded-full",
                                            isWorkGuruConnected ? "bg-emerald-500" : "bg-slate-400"
                                        )} />
                                        {isWorkGuruConnected ? "WorkGuru Connected" : "WorkGuru Not Connected"}
                                    </Badge>
                                </div>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                    Review project structure, tasks, and pricing from Q2C quotations. Live project creation in WorkGuru is coming soon.
                                </p>
                            </div>
                        </div>

                        {/* Top Action Buttons */}
                        <div className="flex items-center gap-2.5">
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setIsQuotePickerOpen(true)}
                                className="rounded-lg flex items-center gap-1.5 font-medium text-xs border-input h-8"
                            >
                                <Plus size={14} />
                                {selectedQuoteIds.length === 0 ? "Select Quotes" : `Selected Quotes (${selectedQuoteIds.length})`}
                            </Button>

                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => fetchPreview()}
                                disabled={loading || selectedQuoteIds.length === 0}
                                className="rounded-lg flex items-center gap-1.5 font-medium text-xs border-input h-8"
                            >
                                <RefreshCw size={13} className={cn(loading && "animate-spin")} />
                                Refresh Preview
                            </Button>
                        </div>
                    </div>
                </div>
            </div>

            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
                {/* Project Group Settings Card */}
                <div className="bg-card rounded-xl border border-border shadow-xs p-4 sm:p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
                        <div>
                            <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                                <Briefcase size={16} className="text-blue-600 dark:text-blue-400" />
                                Project Group
                            </h2>
                            <p className="text-xs text-muted-foreground mt-0.5">
                                Proposed projects in this batch share this parent group number and group details.
                            </p>
                        </div>

                        {previewData && (
                            <div className="flex items-center gap-2">
                                <span className={cn(
                                    "text-xs font-medium px-2.5 py-1 rounded-full border flex items-center gap-1.5",
                                    previewData.validation.apiVerificationStatus === 'VERIFIED' && "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60",
                                    previewData.validation.apiVerificationStatus === 'FAILED' && "bg-rose-50 dark:bg-red-950/40 text-rose-700 dark:text-red-300 border-rose-200 dark:border-red-800/60",
                                    previewData.validation.apiVerificationStatus === 'UNCONFIGURED' && "bg-muted text-muted-foreground border-border",
                                    previewData.validation.apiVerificationStatus === 'UNVERIFIED' && "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60"
                                )}>
                                    {previewData.validation.apiVerificationStatus === 'VERIFIED' ? (
                                        <CheckCircle2 size={13} className="text-emerald-600" />
                                    ) : previewData.validation.apiVerificationStatus === 'FAILED' ? (
                                        <AlertCircle size={13} className="text-rose-600 dark:text-red-300" />
                                    ) : (
                                        <HelpCircle size={13} className="text-muted-foreground" />
                                    )}
                                    {previewData.validation.apiVerificationStatus === 'UNCONFIGURED'
                                        ? 'Duplicate Check Unverified'
                                        : previewData.validation.apiVerificationStatus}
                                </span>
                            </div>
                        )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div>
                            <label className="text-xs font-semibold text-foreground/85 block mb-1">
                                Group Number *
                            </label>
                            <input
                                type="text"
                                value={projectGroupNumber}
                                onChange={e => setProjectGroupNumber(e.target.value)}
                                placeholder="e.g. 12611"
                                className="w-full text-sm font-semibold px-3 py-1.5 h-9 bg-card border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors text-foreground"
                            />
                        </div>

                        <div className="lg:col-span-2">
                            <label className="text-xs font-semibold text-foreground/85 block mb-1">
                                Group Description
                            </label>
                            <input
                                type="text"
                                value={projectGroupDescription}
                                onChange={e => setProjectGroupDescription(e.target.value)}
                                placeholder="e.g. Switchboards for Commercial Extension"
                                className="w-full text-sm font-normal px-3 py-1.5 h-9 bg-card border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors text-foreground"
                            />
                        </div>

                        <div>
                            <div className="flex items-center justify-between mb-1">
                                <label className="text-xs font-semibold text-foreground/85">
                                    Group Project Manager
                                </label>
                                {groupProjectManagerName && previewData && previewData.projects.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={handleApplyGroupManagerToAll}
                                        className="text-[11px] text-blue-600 hover:text-blue-700 dark:text-blue-300 font-medium"
                                        title="Apply this manager to all projects in this group"
                                    >
                                        Apply to All
                                    </button>
                                )}
                            </div>
                            <WorkGuruCombobox
                                value={groupProjectManagerName}
                                selectedId={groupProjectManagerId}
                                options={userOptions}
                                isWorkGuruConnected={isWorkGuruConnected}
                                onChange={(name, id) => {
                                    setGroupProjectManagerName(name);
                                    setGroupProjectManagerId(id);
                                }}
                                placeholder="Select manager"
                                searchPlaceholder="Search user..."
                                type="user"
                            />
                        </div>
                    </div>

                    {/* Selected Quotes Chips */}
                    {previewData && previewData.sourceQuotes.length > 0 && (
                        <div className="pt-2 border-t border-border flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-muted-foreground mr-1">
                                Selected Quotes:
                            </span>
                            {previewData.sourceQuotes.map(q => (
                                <span 
                                    key={q.quoteId} 
                                    className="text-xs font-normal px-2.5 py-1 rounded-lg bg-muted/50 text-foreground/85 border border-border flex items-center gap-1.5"
                                >
                                    <strong className="font-semibold text-foreground">{q.quoteNumber} (Rev {q.revision})</strong>
                                    <span className="text-muted-foreground">•</span>
                                    <span>{q.clientCompany}</span>
                                    <span className="text-muted-foreground">•</span>
                                    <span className="text-blue-600 dark:text-blue-400 font-medium">{q.boardCount} {q.boardCount === 1 ? 'board' : 'boards'}</span>
                                </span>
                            ))}
                        </div>
                    )}
                </div>

                {/* Validation Warnings (if any) */}
                {previewData && (!previewData.validation.isValid || previewData.validation.generalWarnings.length > 0) && (
                    <div className="bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl p-4 space-y-2">
                        <div className="flex items-center gap-2 text-amber-950 font-semibold text-xs">
                            <AlertCircle size={15} className="text-amber-600" />
                            Validation Alerts
                        </div>
                        <ul className="list-disc list-inside space-y-1 text-xs text-amber-900 dark:text-amber-300">
                            {previewData.validation.duplicateProjectNumbers.map(dup => (
                                <li key={dup} className="font-semibold text-rose-700 dark:text-red-300">
                                    Duplicate project number proposed: <strong>{dup}</strong>. Each project number must be unique.
                                </li>
                            ))}
                            {previewData.validation.generalWarnings.map((warn, i) => (
                                <li key={i}>{warn}</li>
                            ))}
                        </ul>
                    </div>
                )}

                {/* Batch Summary Stats */}
                {previewData && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                        <div className="bg-card p-4 rounded-xl border border-border shadow-xs">
                            <span className="text-xs font-medium text-muted-foreground block mb-1">
                                Proposed Projects
                            </span>
                            <div className="text-xl font-bold text-foreground tabular-nums">
                                {previewData.batchTotals.projectCount}
                            </div>
                            <span className="text-xs text-muted-foreground mt-0.5 block tabular-nums">
                                {previewData.sourceQuotes.length} {previewData.sourceQuotes.length === 1 ? 'quote' : 'quotes'} selected
                            </span>
                        </div>

                        <div className="bg-card p-4 rounded-xl border border-border shadow-xs">
                            <span className="text-xs font-medium text-muted-foreground block mb-1">
                                Project Value
                            </span>
                            <div className="text-xl font-bold text-foreground tabular-nums">
                                {formatCurrency(previewData.batchTotals.totalSellingPrice, 0)}
                            </div>
                            <span className="text-xs text-emerald-700 dark:text-emerald-300 font-medium mt-0.5 block">
                                Ex GST (Customer Invoicing)
                            </span>
                        </div>

                        <div className="bg-card p-4 rounded-xl border border-border shadow-xs">
                            <span className="text-xs font-medium text-muted-foreground block mb-1">
                                Material Cost
                            </span>
                            <div className="text-xl font-bold text-foreground tabular-nums">
                                {formatCurrency(previewData.batchTotals.totalMaterialCost, 0)}
                            </div>
                            <span className="text-xs text-muted-foreground mt-0.5 block">
                                Non-billable Mat-Est tracking
                            </span>
                        </div>

                        <div className="bg-card p-4 rounded-xl border border-border shadow-xs">
                            <span className="text-xs font-medium text-muted-foreground block mb-1">
                                Labour Hours
                            </span>
                            <div className="text-xl font-bold text-blue-700 dark:text-blue-300 tabular-nums">
                                {previewData.batchTotals.totalLabourHours.toFixed(1)} hrs
                            </div>
                            <span className="text-xs text-muted-foreground mt-0.5 block">
                                Total across workshop tasks
                            </span>
                        </div>
                    </div>
                )}

                {/* Projects Header & Actions */}
                {previewData && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                        <div>
                            <h3 className="text-base font-bold text-foreground tabular-nums">
                                Proposed Projects ({previewData.projects.length})
                            </h3>
                            <p className="text-xs text-muted-foreground">
                                Preview and adjust project numbers, templates, customers, managers, and workshop task hours.
                            </p>
                        </div>

                        <div className="flex items-center gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={handleAutoNumber}
                                className="rounded-lg text-xs font-medium border-input h-8"
                            >
                                Number Projects
                            </Button>

                            <Button
                                variant="outline"
                                size="sm"
                                onClick={handleCopyJson}
                                className="rounded-lg text-xs font-medium border-input flex items-center gap-1.5 h-8"
                            >
                                {copiedJson ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                                {copiedJson ? 'Copied' : 'Copy Preview Data'}
                            </Button>
                        </div>
                    </div>
                )}

                {/* Projects List */}
                {loading && !previewData ? (
                    <div className="bg-card rounded-xl border border-border p-16 flex flex-col items-center justify-center gap-2 text-muted-foreground">
                        <Loader2 className="animate-spin text-blue-600 dark:text-blue-400" size={28} />
                        <span className="text-sm font-semibold text-foreground">Calculating project preview...</span>
                        <span className="text-xs text-muted-foreground">Loading quotes, pricing snapshots, and workshop activities</span>
                    </div>
                ) : !previewData || previewData.projects.length === 0 ? (
                    <div className="bg-card rounded-xl border border-border p-16 text-center space-y-4">
                        <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
                            <Briefcase size={22} />
                        </div>
                        <div className="space-y-1">
                            <h4 className="text-base font-bold text-foreground">No Quotes Selected</h4>
                            <p className="text-xs text-muted-foreground max-w-md mx-auto">
                                Select one or more Q2C quotations to preview proposed WorkGuru projects, templates, and workshop task allocations.
                            </p>
                        </div>
                        <Button onClick={() => setIsQuotePickerOpen(true)} className="bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-medium">
                            Select Quotes
                        </Button>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {previewData.projects.map((project) => {
                            const isDuplicate = previewData.validation.duplicateProjectNumbers.includes(project.projectNumber);
                            return (
                                <ProjectCard
                                    key={project.boardId}
                                    project={project}
                                    isDuplicate={isDuplicate}
                                    customerOptions={customerOptions}
                                    userOptions={userOptions}
                                    isWorkGuruConnected={isWorkGuruConnected}
                                    onUpdateProject={handleProjectUpdate}
                                />
                            );
                        })}
                    </div>
                )}

                {/* Bottom Action Card */}
                {previewData && previewData.projects.length > 0 && (
                    <div className="bg-card rounded-xl border border-border p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-start gap-3">
                            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/40 flex items-center justify-center text-blue-600 dark:text-blue-400 flex-shrink-0">
                                <Briefcase size={18} />
                            </div>
                            <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <h4 className="text-sm font-bold text-foreground">WorkGuru Handover</h4>
                                    <Badge
                                        variant="outline"
                                        className="text-[10px] font-medium px-2 py-0 bg-muted text-muted-foreground border-border"
                                    >
                                        Live creation coming soon
                                    </Badge>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                    Preview calculations, duplicate project number checks, and JSON export are available now. Direct project creation in WorkGuru is coming soon and no live changes are written.
                                </p>
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
                            <Button
                                variant="outline"
                                onClick={handleCheckProjects}
                                disabled={verifying}
                                className="rounded-lg text-xs font-medium border-input h-9 w-full sm:w-auto flex items-center gap-1.5"
                            >
                                {verifying ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                                Check Project Numbers
                            </Button>

                            <Button
                                disabled
                                className="bg-muted text-muted-foreground border border-border cursor-not-allowed rounded-lg font-medium text-xs h-9 w-full sm:w-auto shadow-none gap-2"
                                title="Live project creation in WorkGuru is coming soon"
                            >
                                <span>Create Projects in WorkGuru</span>
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                    Coming soon
                                </span>
                            </Button>
                        </div>
                    </div>
                )}
            </div>

            {/* Quote Selector Modal */}
            <WorkGuruQuotePicker
                isOpen={isQuotePickerOpen}
                onClose={() => setIsQuotePickerOpen(false)}
                selectedQuoteIds={selectedQuoteIds}
                onConfirmSelection={ids => setSelectedQuoteIds(ids)}
            />
        </div>
    );
}
