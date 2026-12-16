'use client';

import { useState, useEffect } from 'react';
import { Database, DollarSign, Save, Loader2, RefreshCw, FileText, Palette } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { AppearanceSelector } from '@/components/Settings/AppearanceSelector';

interface CatalogStat {
    brand: string;
    originalBrand: string | null;
    count: number;
}

interface CostingSettings {
    labourRate: number;
    consumablesPct: number;
    overheadPct: number;
    engineeringPct: number;
    targetMarginPct: number;
    gstPct: number;
    roundingIncrement: number;
    minMarginAlertPct: number;
    copperPricePerKg: number;
}

export default function SettingsPage() {
    const [activeTab, setActiveTab] = useState<'appearance' | 'catalogs' | 'costing'>('appearance');

    // Catalog State
    const [catalogStats, setCatalogStats] = useState<CatalogStat[]>([]);
    const [loadingCatalogs, setLoadingCatalogs] = useState(true);

    // Costing State
    const [settings, setSettings] = useState<CostingSettings>({
        labourRate: 100,
        consumablesPct: 3,
        overheadPct: 20,
        engineeringPct: 20,
        targetMarginPct: 18,
        gstPct: 10,
        roundingIncrement: 100,
        minMarginAlertPct: 5,
        copperPricePerKg: 15.0
    });
    const [loadingSettings, setLoadingSettings] = useState(true);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (activeTab === 'catalogs') {
            fetchCatalogStats();
        } else if (activeTab === 'costing') {
            fetchSettings();
        }
    }, [activeTab]);

    const fetchCatalogStats = async () => {
        setLoadingCatalogs(true);
        try {
            const res = await fetch('/api/catalog?mode=stats');
            if (res.ok) {
                const data = await res.json();
                setCatalogStats(data);
            }
        } catch (error) {
            console.error('Failed to fetch catalog stats', error);
            toast.error('Failed to load catalogs');
        } finally {
            setLoadingCatalogs(false);
        }
    };

    const fetchSettings = async () => {
        setLoadingSettings(true);
        try {
            const res = await fetch('/api/settings');
            if (res.ok) {
                const data = await res.json();
                setSettings({
                    ...data,
                    consumablesPct: (data.consumablesPct || 0.03) * 100,
                    overheadPct: (data.overheadPct || 0.20) * 100,
                    engineeringPct: (data.engineeringPct || 0.20) * 100,
                    targetMarginPct: (data.targetMarginPct || 0.18) * 100,
                    gstPct: (data.gstPct || 0.10) * 100,
                    minMarginAlertPct: (data.minMarginAlertPct || 0.05) * 100,
                });
            }
        } catch (error) {
            console.error('Failed to fetch settings', error);
            toast.error('Failed to load costing defaults');
        } finally {
            setLoadingSettings(false);
        }
    };

    const handleSaveSettings = async () => {
        setSaving(true);
        try {
            const dataToSave = {
                ...settings,
                consumablesPct: settings.consumablesPct / 100,
                overheadPct: settings.overheadPct / 100,
                engineeringPct: settings.engineeringPct / 100,
                targetMarginPct: settings.targetMarginPct / 100,
                gstPct: settings.gstPct / 100,
                minMarginAlertPct: settings.minMarginAlertPct / 100,
            };

            const res = await fetch('/api/settings', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(dataToSave),
            });
            if (res.ok) {
                toast.success('Costing defaults saved successfully');
            } else {
                toast.error('Failed to save settings');
            }
        } catch (error) {
            console.error('Failed to save settings', error);
            toast.error('Failed to save settings');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="min-h-screen bg-background py-12 text-foreground">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="mb-8 sm:mb-12">
                    <h1 className="text-3xl sm:text-4xl font-extrabold text-foreground tracking-tight mb-2 sm:mb-3">Settings</h1>
                    <p className="text-sm sm:text-lg text-muted-foreground max-w-2xl">
                        Configure your workspace appearance, quoting workflow, and available system data.
                    </p>
                </div>

                <div className="flex flex-col lg:flex-row gap-8 lg:gap-12">
                    {/* Sidebar / Tabs */}
                    <aside className="lg:w-72 shrink-0">
                        <div className="flex lg:flex-col bg-muted p-1 rounded-2xl border border-border shadow-inner overflow-x-auto scrollbar-hide no-scrollbar">
                            <button
                                type="button"
                                onClick={() => setActiveTab('appearance')}
                                className={cn(
                                    "flex-1 whitespace-nowrap flex items-center justify-center lg:justify-start gap-3 px-6 py-3.5 text-[11px] font-extrabold uppercase tracking-widest rounded-xl transition-all",
                                    activeTab === 'appearance'
                                        ? "bg-card text-primary-emphasis shadow-sm"
                                        : "text-muted-foreground hover:text-foreground"
                                )}
                            >
                                <Palette size={16} />
                                Appearance
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab('catalogs')}
                                className={cn(
                                    "flex-1 whitespace-nowrap flex items-center justify-center lg:justify-start gap-3 px-6 py-3.5 text-[11px] font-extrabold uppercase tracking-widest rounded-xl transition-all",
                                    activeTab === 'catalogs'
                                        ? "bg-card text-primary-emphasis shadow-sm"
                                        : "text-muted-foreground hover:text-foreground"
                                )}
                            >
                                <Database size={16} />
                                External Catalogs
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab('costing')}
                                className={cn(
                                    "flex-1 whitespace-nowrap flex items-center justify-center lg:justify-start gap-3 px-6 py-3.5 text-[11px] font-extrabold uppercase tracking-widest rounded-xl transition-all",
                                    activeTab === 'costing'
                                        ? "bg-card text-primary-emphasis shadow-sm"
                                        : "text-muted-foreground hover:text-foreground"
                                )}
                            >
                                <DollarSign size={16} />
                                Costing Defaults
                            </button>
                        </div>
                    </aside>

                    {/* Content */}
                    <main className="flex-1 pb-24 lg:pb-0">
                        <div className="bg-card rounded-3xl p-6 sm:p-10 border border-border shadow-sm min-h-[500px]">
                            {activeTab === 'appearance' && <AppearanceSelector />}

                            {activeTab === 'catalogs' && (
                                <div className="space-y-6">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <h2 className="text-xl font-bold text-foreground">External Catalogs</h2>
                                            <p className="text-muted-foreground text-sm">Available supplier pricelists and part data.</p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={fetchCatalogStats}
                                            className="p-2 text-muted-foreground hover:text-primary-emphasis transition-colors"
                                            title="Refresh Data"
                                        >
                                            <RefreshCw size={18} className={loadingCatalogs ? "animate-spin" : ""} />
                                        </button>
                                    </div>

                                    {loadingCatalogs ? (
                                        <div className="flex items-center justify-center py-20">
                                            <Loader2 className="animate-spin text-primary-emphasis" size={32} />
                                        </div>
                                    ) : (
                                        <div className="grid grid-cols-1 gap-4">
                                            {catalogStats.length === 0 ? (
                                                <div className="text-center py-20 bg-muted/50 rounded-3xl border border-dashed border-border">
                                                    <Database className="mx-auto w-12 h-12 text-muted-foreground/50 mb-4" />
                                                    <p className="text-muted-foreground font-medium">No catalogs found in the system.</p>
                                                </div>
                                            ) : (
                                                catalogStats.map((stat) => (
                                                    <div key={stat.brand} className="group flex items-center justify-between p-6 bg-card border border-border rounded-2xl hover:border-primary/40 hover:shadow-md transition-all">
                                                        <div className="flex items-center gap-4">
                                                            <div className="p-3 bg-primary/10 rounded-xl group-hover:bg-primary/15 transition-colors">
                                                                <FileText className="w-6 h-6 text-primary-emphasis" />
                                                            </div>
                                                            <div>
                                                                <p className="font-bold text-foreground text-lg">{stat.brand}</p>
                                                                <p className="text-sm text-muted-foreground tabular-nums">{stat.count} Part Numbers</p>
                                                            </div>
                                                        </div>
                                                        <div className="text-right">
                                                            <span className="inline-block px-3 py-1 bg-muted text-muted-foreground rounded-full text-[10px] font-bold uppercase tracking-wider">
                                                                Active
                                                            </span>
                                                        </div>
                                                    </div>
                                                ))
                                            )}
                                        </div>
                                    )}

                                    <div className="p-4 bg-[var(--status-warning-bg)] border border-[var(--status-warning-border)] rounded-2xl">
                                        <p className="text-[var(--status-warning-fg)] text-xs font-medium">
                                            Note: Catalog management (upload/delete) is restricted to administrators in the Admin Control Center.
                                        </p>
                                    </div>
                                </div>
                            )}

                            {activeTab === 'costing' && (
                                <div className="space-y-8">
                                    <div>
                                        <h2 className="text-xl font-bold text-foreground">Costing Defaults</h2>
                                        <p className="text-muted-foreground text-sm">Configure default parameters used when generating new quotes.</p>
                                    </div>

                                    {loadingSettings ? (
                                        <div className="flex items-center justify-center py-20">
                                            <Loader2 className="animate-spin text-primary-emphasis" size={32} />
                                        </div>
                                    ) : (
                                        <div className="space-y-8">
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
                                                <div className="col-span-1 md:col-span-2">
                                                    <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest border-b border-border pb-2">Financial Targets</h3>
                                                </div>

                                                <div className="space-y-2">
                                                    <label className="text-sm font-bold text-foreground">Labour Rate ($/hr)</label>
                                                    <div className="relative">
                                                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
                                                        <input
                                                            type="number"
                                                            value={settings.labourRate}
                                                            onChange={(e) => setSettings({ ...settings, labourRate: parseFloat(e.target.value) || 0 })}
                                                            className="w-full pl-8 pr-4 py-3 bg-muted/50 border border-input rounded-xl focus:ring-2 focus:ring-ring focus:bg-card transition-all text-foreground font-medium tabular-nums"
                                                        />
                                                    </div>
                                                </div>

                                                <div className="space-y-2">
                                                    <label className="text-sm font-bold text-foreground">Copper Base ($/kg)</label>
                                                    <div className="relative">
                                                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
                                                        <input
                                                            type="number"
                                                            value={settings.copperPricePerKg}
                                                            onChange={(e) => setSettings({ ...settings, copperPricePerKg: parseFloat(e.target.value) || 0 })}
                                                            className="w-full pl-8 pr-4 py-3 bg-muted/50 border border-input rounded-xl focus:ring-2 focus:ring-ring focus:bg-card transition-all text-foreground font-medium tabular-nums"
                                                        />
                                                    </div>
                                                </div>

                                                <div className="space-y-2">
                                                    <label className="text-sm font-bold text-foreground">Target Margin (%)</label>
                                                    <div className="relative">
                                                        <input
                                                            type="number"
                                                            value={settings.targetMarginPct}
                                                            onChange={(e) => setSettings({ ...settings, targetMarginPct: parseFloat(e.target.value) || 0 })}
                                                            className="w-full px-4 py-3 bg-muted/50 border border-input rounded-xl focus:ring-2 focus:ring-ring focus:bg-card transition-all text-foreground font-medium tabular-nums"
                                                        />
                                                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground">%</span>
                                                    </div>
                                                </div>

                                                <div className="space-y-2">
                                                    <label className="text-sm font-bold text-foreground">Consumables (%)</label>
                                                    <div className="relative">
                                                        <input
                                                            type="number"
                                                            value={settings.consumablesPct}
                                                            onChange={(e) => setSettings({ ...settings, consumablesPct: parseFloat(e.target.value) || 0 })}
                                                            className="w-full px-4 py-3 bg-muted/50 border border-input rounded-xl focus:ring-2 focus:ring-ring focus:bg-card transition-all text-foreground font-medium tabular-nums"
                                                        />
                                                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground">%</span>
                                                    </div>
                                                </div>

                                                <div className="col-span-1 md:col-span-2 mt-4">
                                                    <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest border-b border-border pb-2">Overheads & Engineering</h3>
                                                </div>

                                                <div className="space-y-2">
                                                    <label className="text-sm font-bold text-foreground">Overhead Rate (%)</label>
                                                    <div className="relative">
                                                        <input
                                                            type="number"
                                                            value={settings.overheadPct}
                                                            onChange={(e) => setSettings({ ...settings, overheadPct: parseFloat(e.target.value) || 0 })}
                                                            className="w-full px-4 py-3 bg-muted/50 border border-input rounded-xl focus:ring-2 focus:ring-ring focus:bg-card transition-all text-foreground font-medium tabular-nums"
                                                        />
                                                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground">%</span>
                                                    </div>
                                                </div>

                                                <div className="space-y-2">
                                                    <label className="text-sm font-bold text-foreground">Engineering Rate (%)</label>
                                                    <div className="relative">
                                                        <input
                                                            type="number"
                                                            value={settings.engineeringPct}
                                                            onChange={(e) => setSettings({ ...settings, engineeringPct: parseFloat(e.target.value) || 0 })}
                                                            className="w-full px-4 py-3 bg-muted/50 border border-input rounded-xl focus:ring-2 focus:ring-ring focus:bg-card transition-all text-foreground font-medium tabular-nums"
                                                        />
                                                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground">%</span>
                                                    </div>
                                                </div>

                                                <div className="space-y-2">
                                                    <label className="text-sm font-bold text-foreground">Rounding ($)</label>
                                                    <div className="relative">
                                                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
                                                        <input
                                                            type="number"
                                                            value={settings.roundingIncrement}
                                                            onChange={(e) => setSettings({ ...settings, roundingIncrement: parseInt(e.target.value) || 0 })}
                                                            className="w-full pl-8 pr-4 py-3 bg-muted/50 border border-input rounded-xl focus:ring-2 focus:ring-ring focus:bg-card transition-all text-foreground font-medium tabular-nums"
                                                        />
                                                    </div>
                                                </div>

                                                <div className="space-y-2">
                                                    <label className="text-sm font-bold text-foreground">GST Rate (%)</label>
                                                    <div className="relative">
                                                        <input
                                                            type="number"
                                                            value={settings.gstPct}
                                                            onChange={(e) => setSettings({ ...settings, gstPct: parseFloat(e.target.value) || 0 })}
                                                            className="w-full px-4 py-3 bg-muted/50 border border-input rounded-xl focus:ring-2 focus:ring-ring focus:bg-card transition-all text-foreground font-medium tabular-nums"
                                                        />
                                                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground">%</span>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="md:static fixed bottom-0 left-0 right-0 p-4 md:p-0 md:pt-6 md:border-t md:border-border flex justify-end bg-card/85 backdrop-blur-md md:bg-transparent z-40 border-t border-border md:border-none">
                                                <button
                                                    type="button"
                                                    onClick={handleSaveSettings}
                                                    disabled={saving}
                                                    className="w-full md:w-auto flex items-center justify-center gap-2 px-10 py-4 bg-primary text-primary-foreground rounded-2xl font-bold hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-lg active:scale-[0.98]"
                                                >
                                                    {saving ? (
                                                        <>
                                                            <Loader2 className="animate-spin" size={20} />
                                                            Saving...
                                                        </>
                                                    ) : (
                                                        <>
                                                            <Save size={20} />
                                                            Save Costing Defaults
                                                        </>
                                                    )}
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </main>
                </div>
            </div>
        </div>
    );
}
