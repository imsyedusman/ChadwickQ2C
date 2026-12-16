"use client";

import * as React from "react";
import { format, subDays, startOfWeek, endOfWeek, subWeeks, startOfMonth, endOfMonth, subMonths, startOfYear, endOfYear, subYears, isSameDay } from "date-fns";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from "lucide-react";
import { DateRange, DayPicker } from "react-day-picker";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";

interface DateRangePickerProps {
    value: {
        from?: Date;
        to?: Date;
        preset?: string;
    };
    onChange: (value: { from?: Date; to?: Date; preset?: string }) => void;
    className?: string;
}

export function DateRangePicker({
    value,
    onChange,
    className,
}: DateRangePickerProps) {
    const [date, setDate] = React.useState<DateRange | undefined>({
        from: value.from,
        to: value.to,
    });
    const [selectedPreset, setSelectedPreset] = React.useState<string>(value.preset || "all");
    const [isOpen, setIsOpen] = React.useState(false);

    // Update internal state when props change
    React.useEffect(() => {
        setDate({ from: value.from, to: value.to });
        setSelectedPreset(value.preset || "all");
    }, [value]);

    const presets = [
        { label: "All Time", value: "all" },
        { label: "Overdue", value: "overdue" },
        { label: "Due Today", value: "today" },
        { label: "Next 7 Days", value: "next_7_days" },
        { label: "Next 14 Days", value: "next_14_days" },
        { label: "Next 30 Days", value: "next_30_days" },
        { label: "This Month", value: "this_month" },
        { label: "Custom", value: "custom" },
    ];

    const handlePresetSelect = (preset: string) => {
        setSelectedPreset(preset);
        if (preset === "all") {
            onChange({ from: undefined, to: undefined, preset: "all" });
            setIsOpen(false);
            return;
        }
        if (preset === "custom") return;

        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        let from: Date | undefined;
        let to: Date | undefined;

        switch (preset) {
            case "overdue":
                // For overdue, we can't really show a range on the calendar easily 
                // but we can set it to a very past date to today-1
                from = subYears(today, 1);
                to = subDays(today, 1);
                break;
            case "today":
                from = today;
                to = today;
                break;
            case "next_7_days":
                from = today;
                to = subDays(new Date(today.getTime() + 7 * 86400000), 0);
                break;
            case "next_14_days":
                from = today;
                to = subDays(new Date(today.getTime() + 14 * 86400000), 0);
                break;
            case "next_30_days":
                from = today;
                to = subDays(new Date(today.getTime() + 30 * 86400000), 0);
                break;
            case "this_month":
                from = startOfMonth(today);
                to = endOfMonth(today);
                break;
        }

        if (from && to) {
            setDate({ from, to });
            onChange({ from, to, preset });
            setIsOpen(false);
        }
    };

    const handleApply = () => {
        onChange({ from: date?.from, to: date?.to, preset: "custom" });
        setIsOpen(false);
    };

    const displayDate = React.useMemo(() => {
        if (selectedPreset !== "custom" && selectedPreset !== "all") {
            return presets.find(p => p.value === selectedPreset)?.label;
        }
        if (date?.from) {
            if (date.to && !isSameDay(date.from, date.to)) {
                return `${format(date.from, "MMM dd")} - ${format(
                    date.to,
                    "MMM dd"
                )}`;
            }
            return format(date.from, "MMM dd, yyyy");
        }
        return "All Close Dates";
    }, [date, selectedPreset]);

    return (
        <div className={cn("grid gap-2", className)}>
            <Popover open={isOpen} onOpenChange={setIsOpen}>
                <PopoverTrigger asChild>
                    <Button
                        id="date"
                        type="button"
                        variant="outline"
                        size="sm"
                        className={cn(
                            "w-full h-9 justify-start text-left text-xs font-medium rounded-md border-input bg-background shadow-none transition-colors hover:bg-accent/60",
                            selectedPreset !== 'all'
                                ? "border-blue-300 bg-blue-50/70 text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300"
                                : "text-foreground"
                        )}
                    >
                        <CalendarIcon className="mr-1.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate">{displayDate}</span>
                    </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0 rounded-xl border-border shadow-lg overflow-hidden" align="start">
                    <div className="flex flex-col sm:flex-row h-full min-h-[360px]">
                        {/* Sidebar */}
                        <div className="w-full sm:w-[156px] bg-muted/40 border-b sm:border-b-0 sm:border-r border-border p-2.5 flex flex-col gap-0.5">
                            <div className="text-[11px] font-medium text-muted-foreground px-2.5 py-1.5">Presets</div>
                            {presets.map((preset) => (
                                <button
                                    key={preset.value}
                                    type="button"
                                    onClick={() => handlePresetSelect(preset.value)}
                                    className={cn(
                                        "text-left px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors",
                                        selectedPreset === preset.value
                                            ? "bg-background text-[var(--q2c-action,#0062b8)] shadow-xs border border-border"
                                            : "text-muted-foreground hover:text-foreground hover:bg-background/60"
                                    )}
                                >
                                    {preset.label}
                                </button>
                            ))}
                            <div className="mt-auto pt-3">
                                <Button
                                    type="button"
                                    size="sm"
                                    onClick={handleApply}
                                    disabled={!date?.from}
                                    className="w-full bg-[var(--q2c-action,#0062b8)] hover:bg-[var(--q2c-action-hover,#00549f)] text-[var(--q2c-action-text,#ffffff)]"
                                >
                                    Apply
                                </Button>
                            </div>
                        </div>

                        {/* Calendar */}
                        <div className="p-3.5 bg-popover">
                            <DayPicker
                                mode="range"
                                defaultMonth={date?.from}
                                selected={date}
                                onSelect={setDate}
                                showOutsideDays
                                className="p-0 m-0"
                                classNames={{
                                    months: "flex flex-col sm:flex-row space-y-4 sm:space-x-4 sm:space-y-0",
                                    month: "space-y-4",
                                    month_caption: "flex justify-center pt-1 relative items-center h-10 mb-4",
                                    caption_label: "text-sm font-bold text-foreground",
                                    nav: "flex items-center gap-1",
                                    button_previous: cn(
                                        "absolute left-1 h-7 w-7 bg-card border border-border flex items-center justify-center rounded-lg text-muted-foreground hover:text-primary hover:border-primary/40 transition-all shadow-xs z-10"
                                    ),
                                    button_next: cn(
                                        "absolute right-1 h-7 w-7 bg-card border border-border flex items-center justify-center rounded-lg text-muted-foreground hover:text-primary hover:border-primary/40 transition-all shadow-xs z-10"
                                    ),
                                    month_grid: "w-full border-collapse space-y-1",
                                    weekdays: "flex",
                                    weekday: "text-muted-foreground rounded-md w-9 font-bold text-[10px] uppercase tracking-wider text-center",
                                    week: "flex w-full mt-2",
                                    day: cn(
                                        "h-9 w-9 p-0 font-bold text-foreground aria-selected:opacity-100 hover:bg-accent hover:text-accent-foreground rounded-md transition-colors flex items-center justify-center"
                                    ),
                                    range_start: "bg-primary text-primary-foreground rounded-l-md hover:bg-primary hover:text-primary-foreground",
                                    range_end: "bg-primary text-primary-foreground rounded-r-md hover:bg-primary hover:text-primary-foreground",
                                    selected: "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground focus:bg-primary focus:text-primary-foreground",
                                    today: "bg-muted text-primary",
                                    outside: "text-muted-foreground opacity-45",
                                    disabled: "text-muted-foreground opacity-45",
                                    range_middle: "aria-selected:bg-primary/15 aria-selected:text-foreground",
                                    hidden: "invisible",
                                }}
                                components={{
                                    Chevron: (props) => {
                                        if (props.orientation === 'left') return <ChevronLeft className="h-4 w-4" />;
                                        return <ChevronRight className="h-4 w-4" />;
                                    }
                                }}
                            />
                        </div>
                    </div>
                </PopoverContent>
            </Popover>
        </div>
    );
}
