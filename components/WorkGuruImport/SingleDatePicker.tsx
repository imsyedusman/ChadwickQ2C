'use client';

import * as React from 'react';
import { format } from 'date-fns';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { DayPicker } from 'react-day-picker';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

interface SingleDatePickerProps {
    value?: string; // YYYY-MM-DD
    onChange: (dateStr: string) => void;
    placeholder?: string;
    className?: string;
    disabled?: boolean;
}

function parseLocalDate(dateStr?: string): Date | undefined {
    if (!dateStr || dateStr.trim() === '') return undefined;
    const parts = dateStr.trim().split('-');
    if (parts.length === 3) {
        const y = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10) - 1;
        const d = parseInt(parts[2], 10);
        if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
            return new Date(y, m, d);
        }
    }
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? undefined : d;
}

function formatToDateStr(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

export default function SingleDatePicker({
    value,
    onChange,
    placeholder = 'Select due date',
    className,
    disabled = false
}: SingleDatePickerProps) {
    const [open, setOpen] = React.useState(false);

    const selectedDate = React.useMemo(() => parseLocalDate(value), [value]);

    const handleSelect = (date: Date | undefined) => {
        if (!date) {
            onChange('');
        } else {
            onChange(formatToDateStr(date));
        }
        setOpen(false);
    };

    const handleClear = (e: React.MouseEvent) => {
        e.stopPropagation();
        onChange('');
    };

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    disabled={disabled}
                    className={cn(
                        "w-full h-9 px-3 flex items-center justify-between text-left text-sm rounded-lg border border-input bg-card transition-colors hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring",
                        !selectedDate && "text-muted-foreground",
                        disabled && "opacity-50 cursor-not-allowed bg-muted/50",
                        className
                    )}
                >
                    <span className="flex items-center gap-2 truncate">
                        <CalendarIcon className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                        <span className="truncate">
                            {selectedDate ? format(selectedDate, 'dd/MM/yyyy') : placeholder}
                        </span>
                    </span>
                    {selectedDate && !disabled && (
                        <button
                            type="button"
                            onClick={handleClear}
                            className="p-0.5 text-muted-foreground hover:text-muted-foreground rounded transition-colors"
                        >
                            <X className="h-3.5 w-3.5" />
                        </button>
                    )}
                </button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-3 rounded-xl border border-border bg-card shadow-xl" align="start">
                <DayPicker
                    mode="single"
                    selected={selectedDate}
                    onSelect={handleSelect}
                    defaultMonth={selectedDate || new Date()}
                    showOutsideDays
                    className="p-0 m-0"
                    classNames={{
                        months: "flex flex-col space-y-3",
                        month: "space-y-3",
                        month_caption: "flex justify-center pt-1 relative items-center h-8 mb-2",
                        caption_label: "text-sm font-semibold text-foreground",
                        nav: "flex items-center gap-1",
                        button_previous: cn(
                            "absolute left-1 h-7 w-7 bg-card border border-border flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors shadow-sm z-10"
                        ),
                        button_next: cn(
                            "absolute right-1 h-7 w-7 bg-card border border-border flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors shadow-sm z-10"
                        ),
                        month_grid: "w-full border-collapse space-y-1",
                        weekdays: "flex",
                        weekday: "text-muted-foreground rounded-md w-8 font-medium text-xs text-center",
                        week: "flex w-full mt-1",
                        day: cn(
                            "h-8 w-8 p-0 text-sm font-normal aria-selected:opacity-100 hover:bg-primary-tint-hover dark:bg-primary-tint hover:text-primary-emphasis dark:text-primary-emphasis rounded-md transition-colors flex items-center justify-center"
                        ),
                        selected: "bg-primary text-primary-foreground font-medium hover:bg-primary-hover hover:text-white focus:bg-primary focus:text-white",
                        today: "bg-muted font-semibold text-primary-emphasis",
                        outside: "text-gray-300 opacity-50",
                        disabled: "text-gray-300 opacity-40 cursor-not-allowed",
                        hidden: "invisible",
                    }}
                    components={{
                        Chevron: (props) => {
                            if (props.orientation === 'left') return <ChevronLeft className="h-4 w-4" />;
                            return <ChevronRight className="h-4 w-4" />;
                        }
                    }}
                />
            </PopoverContent>
        </Popover>
    );
}
