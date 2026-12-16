'use client';

import * as React from 'react';
import { Check, ChevronsUpDown, Search, User, Building2, AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';

export interface ComboboxOption {
    id?: number;
    name: string;
    subtitle?: string;
}

interface WorkGuruComboboxProps {
    value?: string;
    selectedId?: number;
    options: ComboboxOption[];
    onChange: (name: string, id?: number) => void;
    placeholder?: string;
    searchPlaceholder?: string;
    emptyText?: string;
    type?: 'customer' | 'user';
    isWorkGuruConnected?: boolean;
    disabled?: boolean;
    className?: string;
    suggestedMatch?: string;
}

export default function WorkGuruCombobox({
    value = '',
    selectedId,
    options,
    onChange,
    placeholder = 'Select option...',
    searchPlaceholder = 'Search...',
    emptyText = 'No options found.',
    type = 'customer',
    isWorkGuruConnected = true,
    disabled = false,
    className,
    suggestedMatch
}: WorkGuruComboboxProps) {
    const [open, setOpen] = React.useState(false);
    const [query, setQuery] = React.useState('');

    const filteredOptions = React.useMemo(() => {
        if (!query.trim()) return options;
        const q = query.toLowerCase().trim();
        return options.filter(opt => 
            opt.name.toLowerCase().includes(q) || 
            (opt.subtitle && opt.subtitle.toLowerCase().includes(q))
        );
    }, [options, query]);

    const Icon = type === 'customer' ? Building2 : User;

    const handleSelectOption = (opt: ComboboxOption) => {
        onChange(opt.name, opt.id);
        setOpen(false);
        setQuery('');
    };

    const handleCustomSubmit = () => {
        if (query.trim()) {
            onChange(query.trim(), undefined);
            setOpen(false);
            setQuery('');
        }
    };

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    disabled={disabled}
                    className={cn(
                        "w-full h-9 px-3 flex items-center justify-between text-left text-sm rounded-lg border border-input bg-card transition-colors hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500",
                        !value && "text-muted-foreground",
                        disabled && "opacity-50 cursor-not-allowed bg-muted/50",
                        className
                    )}
                >
                    <span className="flex items-center gap-2 truncate">
                        <Icon className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                        <span className="truncate text-foreground font-normal">
                            {value || placeholder}
                        </span>
                        {selectedId && (
                            <span className="px-1.5 py-0.2 text-[10px] font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 rounded">
                                ID {selectedId}
                            </span>
                        )}
                        {!selectedId && value && isWorkGuruConnected && (
                            <span className="px-1.5 py-0.2 text-[10px] font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 rounded">
                                Unlinked
                            </span>
                        )}
                    </span>
                    <ChevronsUpDown className="h-4 w-4 text-muted-foreground flex-shrink-0 ml-1" />
                </button>
            </PopoverTrigger>
            <PopoverContent className="w-[320px] p-0 rounded-xl border border-border bg-card shadow-xl" align="start">
                <Command shouldFilter={false} className="rounded-xl overflow-hidden">
                    <CommandInput 
                        placeholder={searchPlaceholder} 
                        value={query}
                        onValueChange={setQuery}
                        className="h-10 text-sm border-b border-border"
                    />
                    
                    {!isWorkGuruConnected && (
                        <div className="px-3 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-100 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                            <AlertCircle className="h-3.5 w-3.5 flex-shrink-0 text-amber-600" />
                            <span>WorkGuru not connected. You can type names manually.</span>
                        </div>
                    )}

                    {suggestedMatch && !selectedId && (
                        <div className="p-2 bg-blue-50 dark:bg-blue-950/40 border-b border-blue-100 dark:border-blue-800/60 flex items-center justify-between text-xs text-blue-900 dark:text-blue-300">
                            <span className="truncate">Suggested: <strong>{suggestedMatch}</strong></span>
                            {options.find(o => o.name === suggestedMatch) && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        const opt = options.find(o => o.name === suggestedMatch);
                                        if (opt) handleSelectOption(opt);
                                    }}
                                    className="px-2 py-0.5 bg-blue-600 text-white rounded text-[11px] font-medium hover:bg-blue-700 ml-2"
                                >
                                    Select
                                </button>
                            )}
                        </div>
                    )}

                    <CommandList className="max-h-[240px] overflow-y-auto p-1">
                        {filteredOptions.length === 0 ? (
                            <div className="py-4 px-3 text-center text-sm text-muted-foreground">
                                <div>{emptyText}</div>
                                {query.trim() && (
                                    <button
                                        type="button"
                                        onClick={handleCustomSubmit}
                                        className="mt-2 text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-300 underline"
                                    >
                                        Use &quot;{query.trim()}&quot; as manual name
                                    </button>
                                )}
                            </div>
                        ) : (
                            <CommandGroup>
                                {filteredOptions.map((opt) => {
                                    const isSelected = selectedId 
                                        ? selectedId === opt.id 
                                        : value.toLowerCase() === opt.name.toLowerCase();

                                    return (
                                        <CommandItem
                                            key={`${opt.id || opt.name}`}
                                            value={opt.name}
                                            onSelect={() => handleSelectOption(opt)}
                                            className="px-2.5 py-1.5 rounded-lg text-sm text-foreground/85 flex items-center justify-between hover:bg-muted cursor-pointer transition-colors"
                                        >
                                            <div className="flex flex-col truncate pr-2">
                                                <span className="font-normal text-foreground truncate">{opt.name}</span>
                                                {opt.subtitle && (
                                                    <span className="text-xs text-muted-foreground truncate">{opt.subtitle}</span>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-1.5 flex-shrink-0">
                                                {opt.id && (
                                                    <span className="text-[10px] text-muted-foreground font-normal">#{opt.id}</span>
                                                )}
                                                {isSelected && (
                                                    <Check className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                                                )}
                                            </div>
                                        </CommandItem>
                                    );
                                })}
                            </CommandGroup>
                        )}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}
