'use client';

import React, { useState } from 'react';
import { 
    ChevronDown, 
    ChevronUp, 
    AlertCircle, 
    Check, 
    Clock, 
    DollarSign, 
    Package, 
    Wrench, 
    Calendar,
    Building2,
    FileText,
    Info,
    Warehouse as WarehouseIcon,
    Layers,
    UserCheck
} from 'lucide-react';
import { ProposedWorkGuruProject, WorkGuruTemplateId, WorkGuruTaskLine } from '@/lib/workguru/types';
import { WORKGURU_TEMPLATES } from '@/lib/workguru/template-definitions';
import { formatCurrency } from '@/lib/utils';
import { cn } from '@/lib/utils';
import SingleDatePicker from './SingleDatePicker';
import WorkGuruCombobox, { ComboboxOption } from './WorkGuruCombobox';
import UnallocatedLabourSection from './UnallocatedLabourSection';

interface ProjectCardProps {
    project: ProposedWorkGuruProject;
    isDuplicate: boolean;
    customerOptions: ComboboxOption[];
    userOptions: ComboboxOption[];
    isWorkGuruConnected: boolean;
    onUpdateProject: (boardId: string, diff: Partial<ProposedWorkGuruProject>) => void;
}

export default function ProjectCard({
    project,
    isDuplicate,
    customerOptions,
    userOptions,
    isWorkGuruConnected,
    onUpdateProject
}: ProjectCardProps) {
    const [isExpanded, setIsExpanded] = useState(true);
    const [activeTab, setActiveTab] = useState<'tasks' | 'products' | 'estimate'>('tasks');
    const [showMoreDetails, setShowMoreDetails] = useState(false);

    const handleFieldChange = (field: keyof ProposedWorkGuruProject, value: any) => {
        onUpdateProject(project.boardId, { [field]: value });
    };

    const handleTaskHoursChange = (taskName: string, budgetHours: number) => {
        const nextTasks = project.tasks.map(t => {
            if (t.name === taskName) {
                const calculatedCost = Number((budgetHours * t.taskCostRate).toFixed(2));
                return {
                    ...t,
                    budgetHours,
                    calculatedCost,
                    requiresReview: false
                };
            }
            return t;
        });

        const totalLabourHours = Number(nextTasks.reduce((sum, t) => sum + t.budgetHours, 0).toFixed(2));

        onUpdateProject(project.boardId, {
            tasks: nextTasks,
            financials: {
                ...project.financials,
                totalLabourHours,
                calculatedLabourCost: Number((totalLabourHours * project.financials.effectiveLabourRate).toFixed(2))
            }
        });
    };

    const handleTaskCostRateChange = (taskName: string, taskCostRate: number) => {
        const nextTasks = project.tasks.map(t => {
            if (t.name === taskName) {
                const calculatedCost = Number((t.budgetHours * taskCostRate).toFixed(2));
                return {
                    ...t,
                    taskCostRate,
                    calculatedCost,
                    isVerifiedRate: false
                };
            }
            return t;
        });

        onUpdateProject(project.boardId, { tasks: nextTasks });
    };

    const handleAssignUnallocatedLabour = (taskName: string) => {
        const hoursToAdd = project.unallocatedLabour.totalHours;
        const prevAssignedTask = project.unallocatedLabour.assignedTaskName;

        const nextTasks = project.tasks.map(t => {
            let nextHours = t.budgetHours;
            // Subtract previous assignment if changing
            if (prevAssignedTask && t.name === prevAssignedTask) {
                nextHours = Math.max(0, Number((nextHours - hoursToAdd).toFixed(2)));
            }
            // Add new assignment
            if (taskName && t.name === taskName) {
                nextHours = Number((nextHours + hoursToAdd).toFixed(2));
            }
            const calculatedCost = Number((nextHours * t.taskCostRate).toFixed(2));
            return {
                ...t,
                budgetHours: nextHours,
                calculatedCost
            };
        });

        onUpdateProject(project.boardId, {
            tasks: nextTasks,
            unallocatedLabour: {
                ...project.unallocatedLabour,
                assignedTaskName: taskName || undefined
            }
        });
    };

    const templateOptions: WorkGuruTemplateId[] = ['IFC', 'IFM', 'MISC', 'OS', 'S'];

    return (
        <div className={cn(
            "rounded-xl border bg-card shadow-sm transition-all overflow-hidden",
            isDuplicate ? "border-rose-300 ring-2 ring-rose-500/20" : "border-border hover:border-input"
        )}>
            {/* Header / Summary Bar */}
            <div className="p-4 sm:p-5 border-b border-border flex flex-col md:flex-row md:items-center justify-between gap-4 bg-muted/50">
                <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                        <span className="px-2 py-0.5 rounded text-xs font-semibold bg-muted text-foreground/85 border border-border">
                            {project.formattedQuoteNumber}
                        </span>
                        <span className="text-xs text-muted-foreground font-normal">
                            Board: <strong className="text-foreground">{project.boardId}</strong>
                        </span>
                        {project.enclosureType && (
                            <span className="px-2 py-0.5 rounded text-xs font-medium bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60">
                                {project.enclosureType} Enclosure
                            </span>
                        )}
                        {isDuplicate && (
                            <span className="px-2 py-0.5 rounded text-xs font-semibold bg-rose-100 dark:bg-red-950/60 text-rose-800 dark:text-red-300 border border-rose-300 flex items-center gap-1">
                                <AlertCircle className="h-3.5 w-3.5" />
                                Duplicate Project Number
                            </span>
                        )}
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                        <div className="w-full sm:w-44 flex-shrink-0">
                            <label className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide block mb-1">
                                Project Number
                            </label>
                            <input
                                type="text"
                                value={project.projectNumber}
                                onChange={e => handleFieldChange('projectNumber', e.target.value)}
                                placeholder="e.g. 12611-01"
                                className={cn(
                                    "w-full h-9 px-3 text-sm rounded-lg border font-semibold transition-colors focus:outline-none focus:ring-2",
                                    isDuplicate 
                                        ? "border-rose-400 bg-rose-50/30 dark:bg-red-950/40 text-rose-900 dark:text-red-300 focus:ring-rose-500/20"
                                        : "border-input bg-card text-foreground focus:border-blue-500 focus:ring-blue-500/20"
                                )}
                            />
                        </div>

                        <div className="flex-1 min-w-0">
                            <label className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide block mb-1">
                                Project Name
                            </label>
                            <input
                                type="text"
                                value={project.projectName}
                                onChange={e => handleFieldChange('projectName', e.target.value)}
                                placeholder="Project Name"
                                className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-card text-foreground font-medium transition-colors focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                            />
                        </div>
                    </div>
                </div>

                {/* Key Metrics Quick Ribbon */}
                <div className="flex items-center gap-4 sm:gap-6 pt-3 md:pt-0 border-t md:border-t-0 border-border flex-shrink-0 tabular-nums">
                    <div className="text-right">
                        <div className="text-[11px] text-muted-foreground font-medium">Selling Price</div>
                        <div className="text-base font-bold text-foreground">
                            {formatCurrency(project.financials.sellingPrice)}
                        </div>
                    </div>
                    <div className="text-right">
                        <div className="text-[11px] text-muted-foreground font-medium">Material Cost</div>
                        <div className="text-sm font-semibold text-foreground/85">
                            {formatCurrency(project.financials.estimatedMaterialCost)}
                        </div>
                    </div>
                    <div className="text-right">
                        <div className="text-[11px] text-muted-foreground font-medium">Labour Hours</div>
                        <div className="text-sm font-semibold text-blue-700 dark:text-blue-300">
                            {project.financials.totalLabourHours} hrs
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => setIsExpanded(!isExpanded)}
                        className="p-2 text-muted-foreground hover:text-muted-foreground rounded-lg hover:bg-muted transition-colors"
                        title={isExpanded ? "Collapse project details" : "Expand project details"}
                    >
                        {isExpanded ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
                    </button>
                </div>
            </div>

            {/* Expanded Body */}
            {isExpanded && (
                <div className="p-4 sm:p-6 space-y-6">
                    {/* Primary Field Inputs */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {/* Template */}
                        <div>
                            <label className="text-xs font-semibold text-foreground/85 block mb-1.5">
                                WorkGuru Template
                            </label>
                            <select
                                value={project.templateId}
                                onChange={e => handleFieldChange('templateId', e.target.value as WorkGuruTemplateId)}
                                className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-card text-foreground font-normal focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                            >
                                {templateOptions.map(t => (
                                    <option key={t} value={t}>
                                        {t} — {WORKGURU_TEMPLATES[t].name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Customer */}
                        <div>
                            <div className="flex items-center justify-between mb-1.5">
                                <label className="text-xs font-semibold text-foreground/85">
                                    Customer
                                </label>
                                {project.clientMatchStatus === 'MATCHED' && (
                                    <span className="text-[10px] text-emerald-700 dark:text-emerald-300 font-medium flex items-center gap-1">
                                        <Check className="h-3 w-3" /> Matched
                                    </span>
                                )}
                            </div>
                            <WorkGuruCombobox
                                value={project.clientName}
                                selectedId={project.clientId}
                                options={customerOptions}
                                isWorkGuruConnected={isWorkGuruConnected}
                                onChange={(name, id) => {
                                    handleFieldChange('clientName', name);
                                    handleFieldChange('clientId', id);
                                    // Default billing customer if not independently overridden
                                    if (!project.billingCustomerName || project.billingCustomerName === project.clientName) {
                                        handleFieldChange('billingCustomerName', name);
                                        handleFieldChange('billingClientId', id);
                                    }
                                }}
                                placeholder="Select customer"
                                searchPlaceholder="Search customer..."
                                type="customer"
                            />
                        </div>

                        {/* Billing Customer */}
                        <div>
                            <div className="flex items-center justify-between mb-1.5">
                                <label className="text-xs font-semibold text-foreground/85">
                                    Billing Customer
                                </label>
                                {project.clientName && project.billingCustomerName !== project.clientName && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            handleFieldChange('billingCustomerName', project.clientName);
                                            handleFieldChange('billingClientId', project.clientId);
                                        }}
                                        className="text-[10px] text-blue-600 hover:text-blue-700 dark:text-blue-300 font-medium"
                                    >
                                        Same as Customer
                                    </button>
                                )}
                            </div>
                            <WorkGuruCombobox
                                value={project.billingCustomerName}
                                selectedId={project.billingClientId}
                                options={customerOptions}
                                isWorkGuruConnected={isWorkGuruConnected}
                                onChange={(name, id) => {
                                    handleFieldChange('billingCustomerName', name);
                                    handleFieldChange('billingClientId', id);
                                }}
                                placeholder="Select billing customer"
                                searchPlaceholder="Search customer..."
                                type="customer"
                            />
                        </div>

                        {/* Project Manager */}
                        <div>
                            <label className="text-xs font-semibold text-foreground/85 block mb-1.5">
                                Project Manager
                            </label>
                            <WorkGuruCombobox
                                value={project.projectManagerName}
                                selectedId={project.projectManagerId}
                                options={userOptions}
                                isWorkGuruConnected={isWorkGuruConnected}
                                onChange={(name, id) => {
                                    handleFieldChange('projectManagerName', name);
                                    handleFieldChange('projectManagerId', id);
                                }}
                                placeholder="Select manager"
                                searchPlaceholder="Search user..."
                                type="user"
                            />
                        </div>

                        {/* Due Date */}
                        <div>
                            <label className="text-xs font-semibold text-foreground/85 block mb-1.5">
                                Due Date (DD/MM/YYYY)
                            </label>
                            <SingleDatePicker
                                value={project.dueDate}
                                onChange={d => handleFieldChange('dueDate', d)}
                                placeholder="Select due date"
                            />
                        </div>

                        {/* Short Project Description */}
                        <div className="sm:col-span-2 lg:col-span-3">
                            <label className="text-xs font-semibold text-foreground/85 block mb-1.5">
                                Project Description
                            </label>
                            <input
                                type="text"
                                value={project.projectDescription}
                                onChange={e => handleFieldChange('projectDescription', e.target.value)}
                                placeholder="Short description for WorkGuru"
                                className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-card text-foreground font-normal focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                            />
                        </div>
                    </div>

                    {/* Unallocated Workshop Labour Section */}
                    <UnallocatedLabourSection
                        unallocated={project.unallocatedLabour}
                        availableTasks={project.tasks}
                        onAssignTask={handleAssignUnallocatedLabour}
                    />

                    {/* Tabs: Tasks / Product Lines / Estimate Breakdown */}
                    <div className="border border-border rounded-xl overflow-hidden bg-card">
                        <div className="flex border-b border-border bg-muted/50 px-4 pt-2">
                            <button
                                type="button"
                                onClick={() => setActiveTab('tasks')}
                                className={cn(
                                    "pb-2.5 px-3 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5",
                                    activeTab === 'tasks'
                                        ? "border-blue-600 text-blue-600 dark:text-blue-400"
                                        : "border-transparent text-muted-foreground hover:text-foreground"
                                )}
                            >
                                <Wrench className="h-3.5 w-3.5" />
                                Tasks ({project.tasks.length})
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab('products')}
                                className={cn(
                                    "pb-2.5 px-3 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5",
                                    activeTab === 'products'
                                        ? "border-blue-600 text-blue-600 dark:text-blue-400"
                                        : "border-transparent text-muted-foreground hover:text-foreground"
                                )}
                            >
                                <Package className="h-3.5 w-3.5" />
                                Product Lines ({project.productLines.length})
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab('estimate')}
                                className={cn(
                                    "pb-2.5 px-3 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5",
                                    activeTab === 'estimate'
                                        ? "border-blue-600 text-blue-600 dark:text-blue-400"
                                        : "border-transparent text-muted-foreground hover:text-foreground"
                                )}
                            >
                                <DollarSign className="h-3.5 w-3.5" />
                                Estimate Breakdown
                            </button>
                        </div>

                        {/* Tasks Tab Content */}
                        {activeTab === 'tasks' && (
                            <div className="p-4 overflow-x-auto">
                                <div className="text-xs text-muted-foreground mb-3 flex items-center justify-between">
                                    <span>
                                        Tasks for template <strong>{WORKGURU_TEMPLATES[project.templateId].name}</strong>. Hours mapped from Q2C workshop activities:
                                    </span>
                                    <span className="text-muted-foreground">
                                        Total Budgeted: <strong className="text-foreground">{project.financials.totalLabourHours} hrs</strong>
                                    </span>
                                </div>

                                <table className="w-full text-left border-collapse text-xs">
                                    <thead>
                                        <tr className="border-b border-border text-muted-foreground bg-muted/50">
                                            <th className="py-2 px-3 font-semibold">Task Name</th>
                                            <th className="py-2 px-3 font-semibold text-right w-28">Budget Hours</th>
                                            <th className="py-2 px-3 font-semibold text-right w-32">WorkGuru Cost Rate</th>
                                            <th className="py-2 px-3 font-semibold text-right w-28">Forecast Cost</th>
                                            <th className="py-2 px-3 font-semibold text-center w-32">Status</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {project.tasks.map((task) => (
                                            <tr key={task.name} className="hover:bg-muted/60 transition-colors">
                                                <td className="py-2 px-3">
                                                    <div className="font-medium text-foreground">{task.name}</div>
                                                    {task.workshopActivityLabel && (
                                                        <div className="text-[11px] text-muted-foreground">
                                                            Source: {task.workshopActivityLabel}
                                                        </div>
                                                    )}
                                                    {task.notes && (
                                                        <div className="text-[11px] text-muted-foreground">
                                                            {task.notes}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="py-2 px-3 text-right">
                                                    <input
                                                        type="number"
                                                        step="0.1"
                                                        min="0"
                                                        value={task.budgetHours}
                                                        onChange={e => handleTaskHoursChange(task.name, Math.max(0, parseFloat(e.target.value) || 0))}
                                                        className="w-20 h-7 text-right px-2 rounded border border-border text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                                                    />
                                                </td>
                                                <td className="py-2 px-3 text-right">
                                                    <div className="flex items-center justify-end gap-1">
                                                        <span className="text-muted-foreground">$</span>
                                                        <input
                                                            type="number"
                                                            step="1"
                                                            min="0"
                                                            value={task.taskCostRate}
                                                            onChange={e => handleTaskCostRateChange(task.name, Math.max(0, parseFloat(e.target.value) || 0))}
                                                            placeholder="0"
                                                            className="w-16 h-7 text-right px-2 rounded border border-border text-xs font-normal text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                                                        />
                                                        <span className="text-muted-foreground">/h</span>
                                                    </div>
                                                </td>
                                                <td className="py-2 px-3 text-right font-medium text-foreground">
                                                    {formatCurrency(task.calculatedCost)}
                                                </td>
                                                <td className="py-2 px-3 text-center">
                                                    {task.requiresReview ? (
                                                        <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60">
                                                            Requires Review
                                                        </span>
                                                    ) : task.isQ2cCalculated ? (
                                                        <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                                                            Calculated
                                                        </span>
                                                    ) : (
                                                        <span className="px-2 py-0.5 rounded text-[11px] font-normal text-muted-foreground">
                                                            Template Task
                                                        </span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        {/* Product Lines Tab Content */}
                        {activeTab === 'products' && (
                            <div className="p-4">
                                <div className="text-xs text-muted-foreground mb-3">
                                    WorkGuru standard lines: 1 billable switchboard item for invoicing and 1 non-billable <span className="font-semibold text-foreground/85">Mat-Est</span> item for tracking estimated procurement cost:
                                </div>

                                <table className="w-full text-left border-collapse text-xs">
                                    <thead>
                                        <tr className="border-b border-border text-muted-foreground bg-muted/50">
                                            <th className="py-2 px-3 font-semibold">Product Code</th>
                                            <th className="py-2 px-3 font-semibold">Description</th>
                                            <th className="py-2 px-3 font-semibold text-center w-20">Billable</th>
                                            <th className="py-2 px-3 font-semibold text-right w-28">Amount</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {project.productLines.map(line => (
                                            <tr key={line.productCode} className="hover:bg-muted/60 transition-colors">
                                                <td className="py-2 px-3 font-semibold text-foreground">
                                                    {line.productCode}
                                                </td>
                                                <td className="py-2 px-3 text-foreground/85">
                                                    {line.description}
                                                </td>
                                                <td className="py-2 px-3 text-center">
                                                    {line.isBillable ? (
                                                        <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                                                            Yes
                                                        </span>
                                                    ) : (
                                                        <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-muted text-muted-foreground border border-border">
                                                            No
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="py-2 px-3 text-right font-semibold text-foreground">
                                                    {formatCurrency(line.totalPrice)}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        {/* Estimate Breakdown Tab Content */}
                        {activeTab === 'estimate' && (
                            <div className="p-4">
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                                    <div className="p-3 bg-muted/50 rounded-lg border border-border">
                                        <div className="text-[11px] text-muted-foreground font-medium">Selling Price</div>
                                        <div className="text-base font-bold text-foreground mt-0.5">
                                            {formatCurrency(project.financials.sellingPrice)}
                                        </div>
                                        <div className="text-[10px] text-muted-foreground mt-1">Rounded to target margin</div>
                                    </div>

                                    <div className="p-3 bg-muted/50 rounded-lg border border-border">
                                        <div className="text-[11px] text-muted-foreground font-medium">Material Cost</div>
                                        <div className="text-base font-bold text-foreground mt-0.5">
                                            {formatCurrency(project.financials.estimatedMaterialCost)}
                                        </div>
                                        {project.financials.sheetmetalUplift > 0 && (
                                            <div className="text-[10px] text-emerald-600 mt-1">
                                                Includes {formatCurrency(project.financials.sheetmetalUplift)} custom uplift
                                            </div>
                                        )}
                                    </div>

                                    <div className="p-3 bg-muted/50 rounded-lg border border-border">
                                        <div className="text-[11px] text-muted-foreground font-medium">Labour (Q2C Estimate)</div>
                                        <div className="text-base font-bold text-blue-700 dark:text-blue-300 mt-0.5">
                                            {formatCurrency(project.financials.calculatedLabourCost)}
                                        </div>
                                        <div className="text-[10px] text-muted-foreground mt-1">
                                            {project.financials.totalLabourHours}h @ ${project.financials.effectiveLabourRate}/h
                                        </div>
                                    </div>

                                    <div className="p-3 bg-muted/50 rounded-lg border border-border">
                                        <div className="text-[11px] text-muted-foreground font-medium">Target Margin</div>
                                        <div className="text-base font-bold text-foreground mt-0.5">
                                            {(project.financials.targetMarginPct * 100).toFixed(1)}%
                                        </div>
                                        <div className="text-[10px] text-muted-foreground mt-1">From quote settings</div>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Collapsible "More details" Section */}
                    <div className="border-t border-border pt-4">
                        <button
                            type="button"
                            onClick={() => setShowMoreDetails(!showMoreDetails)}
                            className="text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1.5 transition-colors"
                        >
                            {showMoreDetails ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                            <span>More details (Customer PO, Warehouse, Schedule & Technical Specs)</span>
                        </button>

                        {showMoreDetails && (
                            <div className="mt-4 p-4 rounded-xl bg-muted/50 border border-border space-y-4">
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                    <div>
                                        <label className="text-xs font-semibold text-foreground/85 block mb-1">
                                            Customer PO Number
                                        </label>
                                        <input
                                            type="text"
                                            value={project.customerPurchaseOrder}
                                            onChange={e => handleFieldChange('customerPurchaseOrder', e.target.value)}
                                            placeholder="e.g. PO-987654"
                                            className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-card text-foreground font-normal focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                                        />
                                    </div>

                                    <div>
                                        <div className="flex items-center justify-between mb-1">
                                            <label className="text-xs font-semibold text-foreground/85">
                                                Warehouse
                                            </label>
                                            {project.warehouseWarning && (
                                                <span className="text-[10px] text-amber-700 dark:text-amber-300 font-medium">
                                                    Unverified
                                                </span>
                                            )}
                                        </div>
                                        <input
                                            type="text"
                                            value={project.warehouseName}
                                            onChange={e => handleFieldChange('warehouseName', e.target.value)}
                                            className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-card text-foreground font-normal focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                                        />
                                        {project.warehouseWarning && (
                                            <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">
                                                {project.warehouseWarning}
                                            </p>
                                        )}
                                    </div>

                                    <div>
                                        <label className="text-xs font-semibold text-foreground/85 block mb-1">
                                            Start Date
                                        </label>
                                        <SingleDatePicker
                                            value={project.startDate}
                                            onChange={d => handleFieldChange('startDate', d)}
                                            placeholder="Select start date"
                                        />
                                    </div>
                                </div>

                                {/* Original Technical Quotation Description (Collapsible Viewer) */}
                                {project.technicalDescriptionBullets && project.technicalDescriptionBullets.length > 0 && (
                                    <div className="mt-3 pt-3 border-t border-border">
                                        <div className="text-xs font-semibold text-foreground/85 mb-2 flex items-center gap-1.5">
                                            <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                                            Technical Quotation Specifications (Reference)
                                        </div>
                                        <div className="p-3 bg-card rounded-lg border border-border text-xs text-muted-foreground max-h-40 overflow-y-auto space-y-1">
                                            {project.technicalDescriptionBullets.map((bullet, idx) => (
                                                <div key={idx} className="flex items-start gap-1.5">
                                                    <span className="text-muted-foreground">•</span>
                                                    <span>{bullet}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
