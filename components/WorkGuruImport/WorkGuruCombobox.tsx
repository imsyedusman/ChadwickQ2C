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
                        "w-full h-9 px-3 flex items-center justify-between text-left text-sm rounded-lg border border-gray-300 bg-white transition-colors hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500",
                        !value && "text-gray-400",
                        disabled && "opacity-50 cursor-not-allowed bg-gray-50",
                        className
                    )}
                >
                    <span className="flex items-center gap-2 truncate">
                        <Icon className="h-4 w-4 text-gray-400 flex-shrink-0" />
                        <span className="truncate text-gray-900 font-normal">
                            {value || placeholder}
                        </span>
                        {selectedId && (
                            <span className="px-1.5 py-0.2 text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 rounded">
                                ID {selectedId}
                            </span>
                        )}
                        {!selectedId && value && isWorkGuruConnected && (
                            <span className="px-1.5 py-0.2 text-[10px] font-medium bg-amber-50 text-amber-700 border border-amber-200 rounded">
                                Unlinked
                            </span>
                        )}
                    </span>
                    <ChevronsUpDown className="h-4 w-4 text-gray-400 flex-shrink-0 ml-1" />
                </button>
            </PopoverTrigger>
            <PopoverContent className="w-[320px] p-0 rounded-xl border border-gray-200 bg-white shadow-xl" align="start">
                <Command shouldFilter={false} className="rounded-xl overflow-hidden">
                    <CommandInput 
                        placeholder={searchPlaceholder} 
                        value={query}
                        onValueChange={setQuery}
                        className="h-10 text-sm border-b border-gray-100"
                    />
                    
                    {!isWorkGuruConnected && (
                        <div className="px-3 py-2 bg-amber-50 border-b border-amber-100 text-xs text-amber-800 flex items-center gap-2">
                            <AlertCircle className="h-3.5 w-3.5 flex-shrink-0 text-amber-600" />
                            <span>WorkGuru not connected. You can type names manually.</span>
                        </div>
                    )}

                    {suggestedMatch && !selectedId && (
                        <div className="p-2 bg-blue-50 border-b border-blue-100 flex items-center justify-between text-xs text-blue-900">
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
                            <div className="py-4 px-3 text-center text-sm text-gray-500">
                                <div>{emptyText}</div>
                                {query.trim() && (
                                    <button
                                        type="button"
                                        onClick={handleCustomSubmit}
                                        className="mt-2 text-xs font-medium text-blue-600 hover:text-blue-700 underline"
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
                                            className="px-2.5 py-1.5 rounded-lg text-sm text-gray-700 flex items-center justify-between hover:bg-gray-100 cursor-pointer transition-colors"
                                        >
                                            <div className="flex flex-col truncate pr-2">
                                                <span className="font-normal text-gray-900 truncate">{opt.name}</span>
                                                {opt.subtitle && (
                                                    <span className="text-xs text-gray-400 truncate">{opt.subtitle}</span>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-1.5 flex-shrink-0">
                                                {opt.id && (
                                                    <span className="text-[10px] text-gray-400 font-normal">#{opt.id}</span>
                                                )}
                                                {isSelected && (
                                                    <Check className="h-4 w-4 text-blue-600" />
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
