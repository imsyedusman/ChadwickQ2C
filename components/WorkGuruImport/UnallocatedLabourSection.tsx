'use client';

import * as React from 'react';
import { AlertCircle, HelpCircle, Check, ArrowRight } from 'lucide-react';
import { UnallocatedLabourGroup, WorkGuruTaskLine } from '@/lib/workguru/types';

interface UnallocatedLabourSectionProps {
    unallocated: UnallocatedLabourGroup;
    availableTasks: WorkGuruTaskLine[];
    onAssignTask: (taskName: string) => void;
}

export default function UnallocatedLabourSection({
    unallocated,
    availableTasks,
    onAssignTask
}: UnallocatedLabourSectionProps) {
    const [showItemDetails, setShowItemDetails] = React.useState(false);

    if (unallocated.totalHours <= 0 && unallocated.items.length === 0) {
        return null;
    }

    const isAssigned = Boolean(unallocated.assignedTaskName);

    return (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/40 p-3.5 mb-4 transition-all">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                    <AlertCircle className="h-4 w-4 text-amber-600 mt-0.5 flex-shrink-0" />
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-amber-950">
                                Unallocated Labour: {unallocated.totalHours} hrs
                            </span>
                            <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-medium border border-amber-200 dark:border-amber-800/60">
                                Requires Task Assignment
                            </span>
                        </div>
                        <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                            Q2C calculated workshop hours for unclassified items that do not automatically map to standard assembly tasks.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                    <label className="text-xs font-medium text-amber-950 whitespace-nowrap">
                        Assign to task:
                    </label>
                    <select
                        value={unallocated.assignedTaskName || ''}
                        onChange={(e) => onAssignTask(e.target.value)}
                        className="text-xs font-normal h-8 px-2.5 bg-card border border-amber-300 rounded-lg text-foreground focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                    >
                        <option value="">-- Choose task to assign --</option>
                        {availableTasks.map(task => (
                            <option key={task.name} value={task.name}>
                                {task.name}
                            </option>
                        ))}
                    </select>
                </div>
            </div>

            {/* Toggle item details */}
            <div className="mt-2.5 pt-2 border-t border-amber-200/60 dark:border-amber-800/60 flex items-center justify-between text-xs">
                <button
                    type="button"
                    onClick={() => setShowItemDetails(!showItemDetails)}
                    className="text-amber-900 dark:text-amber-300 hover:text-amber-950 font-medium underline flex items-center gap-1"
                >
                    {showItemDetails ? 'Hide source items' : `View ${unallocated.items.length} source item(s)`}
                </button>

                {isAssigned ? (
                    <span className="text-emerald-700 dark:text-emerald-300 font-medium flex items-center gap-1">
                        <Check className="h-3.5 w-3.5" />
                        Allocated to {unallocated.assignedTaskName}
                    </span>
                ) : (
                    <span className="text-amber-700 dark:text-amber-300">
                        Hours remain unassigned
                    </span>
                )}
            </div>

            {/* Expanded items list */}
            {showItemDetails && (
                <div className="mt-2 bg-card/80 rounded-lg p-2.5 border border-amber-200/80 dark:border-amber-800/60 text-xs">
                    <table className="w-full text-left">
                        <thead>
                            <tr className="text-muted-foreground border-b border-border pb-1">
                                <th className="font-medium pb-1">Item Description</th>
                                <th className="font-medium pb-1 text-right">Qty</th>
                                <th className="font-medium pb-1 text-right">Hrs/Unit</th>
                                <th className="font-medium pb-1 text-right">Total Hrs</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {unallocated.items.map((item, idx) => (
                                <tr key={`${item.id}-${idx}`} className="text-foreground/85">
                                    <td className="py-1">
                                        <div className="font-normal text-foreground">{item.name}</div>
                                        {item.partNumber && (
                                            <div className="text-[10px] text-muted-foreground">{item.partNumber}</div>
                                        )}
                                    </td>
                                    <td className="py-1 text-right text-muted-foreground">{item.quantity}</td>
                                    <td className="py-1 text-right text-muted-foreground">{item.labourHours}h</td>
                                    <td className="py-1 text-right font-medium text-foreground">{item.totalHours}h</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
