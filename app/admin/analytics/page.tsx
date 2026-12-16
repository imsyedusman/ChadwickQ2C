'use client';

import { useState, useEffect } from 'react';
import { 
    TrendingUp, 
    BarChart3, 
    Users, 
    DollarSign, 
    Target, 
    ArrowUpRight, 
    ArrowDownRight,
    Loader2,
    Calendar,
    Trophy,
    Briefcase
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    CardDescription,
} from '@/components/ui/card';

interface EstimatorStat {
    name: string;
    sent: number;
    won: number;
    lost: number;
    value: number;
}

interface AnalyticsData {
    total: number;
    sent: number;
    won: number;
    lost: number;
    draft: number;
    createdToday: number;
    createdThisWeek: number;
    winRate: number;
    totalValueWon: number;
    monthlyWon: Record<string, number>;
    estimatorStats: Record<string, EstimatorStat>;
}

export default function AnalyticsPage() {
    const [data, setData] = useState<AnalyticsData | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        const fetchAnalytics = async () => {
            try {
                const res = await fetch('/api/admin/analytics');
                if (!res.ok) throw new Error('Failed to fetch analytics');
                const result = await res.json();
                setData(result);
            } catch (error) {
                toast.error('Failed to load analytics data');
            } finally {
                setIsLoading(false);
            }
        };

        fetchAnalytics();
    }, []);

    if (isLoading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
                <Loader2 className="w-12 h-12 text-primary-emphasis animate-spin" />
                <p className="text-muted-foreground font-medium animate-pulse">Analyzing system performance...</p>
            </div>
        );
    }

    if (!data) return null;

    const formatter = new Intl.NumberFormat('en-AU', {
        style: 'currency',
        currency: 'AUD',
        maximumFractionDigits: 0
    });

    const estimatorArray = Object.values(data.estimatorStats).sort((a, b) => b.value - a.value);
    const maxRevenue = Math.max(...Object.values(data.monthlyWon), 1000);

    return (
        <div className="animate-in fade-in duration-700">
            {/* Header section */}
            <div className="mb-8">
                <h1 className="text-3xl font-extrabold text-foreground tracking-tight">Performance Analytics</h1>
                <p className="text-muted-foreground mt-1">Real-time overview of your quoting pipeline and team performance.</p>
            </div>

            {/* Metric Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
                <MetricCard 
                    title="Total Pipeline Value" 
                    value={formatter.format(data.totalValueWon)} 
                    subvalue="Closed Won Revenue"
                    icon={<DollarSign className="w-6 h-6 text-primary-emphasis" />}
                    trend="+12% vs last month"
                    trendUp={true}
                />
                <MetricCard 
                    title="Success Rate" 
                    value={`${data.winRate.toFixed(1)}%`} 
                    subvalue="Won vs Lost Ratio"
                    icon={<Target className="w-6 h-6 text-sky-600 dark:text-sky-400" />}
                />
                <MetricCard 
                    title="Created This Week" 
                    value={data.createdThisWeek.toString()} 
                    subvalue="New quotes added"
                    icon={<Calendar className="w-6 h-6 text-amber-600 dark:text-amber-400" />}
                />
                <MetricCard 
                    title="Created Today" 
                    value={data.createdToday.toString()} 
                    subvalue="Recent activity"
                    icon={<TrendingUp className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />}
                />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Revenue Trend Chart */}
                <Card className="lg:col-span-2 border border-border shadow-sm rounded-3xl overflow-hidden bg-card">
                    <CardHeader className="bg-card border-b border-border p-6">
                        <div className="flex justify-between items-center">
                            <div>
                                <CardTitle className="text-xl font-bold text-foreground">Revenue Trajectory</CardTitle>
                                <CardDescription>Monthly value of finalized contracts</CardDescription>
                            </div>
                            <Calendar className="w-5 h-5 text-muted-foreground" />
                        </div>
                    </CardHeader>
                    <CardContent className="p-8">
                        <div className="h-64 flex items-end justify-between gap-4 border-b border-border/70 pb-3">
                            {Object.entries(data.monthlyWon).map(([month, val]) => (
                                <div key={month} className="flex-1 h-full flex flex-col justify-end items-center gap-3 group">
                                    <div className="relative w-full flex-1 flex items-end">
                                        <div 
                                            className="w-full bg-[var(--chart-1)] rounded-t-xl transition-all duration-700 ease-out group-hover:opacity-90"
                                            style={{ height: `${Math.max(4, (val / maxRevenue) * 100)}%` }}
                                        >
                                            <div className="absolute -top-9 left-1/2 -translate-x-1/2 bg-popover text-popover-foreground border border-border shadow-md text-[10px] font-bold py-1 px-2 rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-10 tabular-nums">
                                                {formatter.format(val)}
                                            </div>
                                        </div>
                                    </div>
                                    <span className="text-xs font-bold text-muted-foreground uppercase tracking-tighter">{month}</span>
                                </div>
                            ))}
                            {Object.entries(data.monthlyWon).length === 0 && (
                                <div className="w-full h-full flex items-center justify-center text-muted-foreground italic">
                                    No finalized quotes recorded yet
                                </div>
                            )}
                        </div>
                    </CardContent>
                </Card>

                {/* Team Leaderboard */}
                <Card className="border border-border shadow-sm rounded-3xl overflow-hidden bg-card">
                    <CardHeader className="bg-card border-b border-border p-6">
                        <div className="flex justify-between items-center">
                            <div>
                                <CardTitle className="text-xl font-bold text-foreground">Top Estimators</CardTitle>
                                <CardDescription>Performance by revenue</CardDescription>
                            </div>
                            <Trophy className="w-5 h-5 text-amber-500" />
                        </div>
                    </CardHeader>
                    <CardContent className="p-0">
                        <div className="divide-y divide-border">
                            {estimatorArray.map((est, i) => (
                                <div key={est.name} className="p-5 flex items-center justify-between hover:bg-muted/50 transition-colors">
                                    <div className="flex items-center gap-3">
                                        <div className={cn(
                                            "w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold",
                                            i === 0 ? "bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border border-[var(--status-warning-border)]" : "bg-muted text-muted-foreground"
                                        )}>
                                            #{i + 1}
                                        </div>
                                        <div>
                                            <p className="text-sm font-bold text-foreground">{est.name}</p>
                                            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest tabular-nums">{est.won} Won / {est.sent} Sent</p>
                                        </div>
                                    </div>
                                    <p className="text-sm font-extrabold text-primary-emphasis tabular-nums">{formatter.format(est.value)}</p>
                                </div>
                            ))}
                            {estimatorArray.length === 0 && (
                                <div className="p-12 text-center text-muted-foreground italic">
                                    No data available
                                </div>
                            )}
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Secondary Stats */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mt-8">
                <Card className="border border-border shadow-sm rounded-3xl p-6 flex flex-col items-center text-center bg-card">
                    <div className="w-12 h-12 rounded-2xl bg-[var(--status-info-bg)] flex items-center justify-center mb-4">
                        <Briefcase className="w-6 h-6 text-[var(--status-info-fg)]" />
                    </div>
                    <h3 className="text-foreground font-bold mb-1">Pipeline Volume</h3>
                    <p className="text-3xl font-black text-foreground tabular-nums">{data.total}</p>
                    <p className="text-xs text-muted-foreground font-medium">Total registered quotes</p>
                </Card>
                <Card className="border border-border shadow-sm rounded-3xl p-6 flex flex-col items-center text-center bg-card">
                    <div className="w-12 h-12 rounded-2xl bg-[var(--status-warning-bg)] flex items-center justify-center mb-4">
                        <TrendingUp className="w-6 h-6 text-[var(--status-warning-fg)]" />
                    </div>
                    <h3 className="text-foreground font-bold mb-1">Avg. Quote Value</h3>
                    <p className="text-3xl font-black text-foreground tabular-nums">
                        {data.won > 0 ? formatter.format(data.totalValueWon / data.won) : '$0'}
                    </p>
                    <p className="text-xs text-muted-foreground font-medium">Based on won deals</p>
                </Card>
                <Card className="border border-border shadow-sm rounded-3xl p-6 flex flex-col items-center text-center bg-card">
                    <div className="w-12 h-12 rounded-2xl bg-[var(--status-danger-bg)] flex items-center justify-center mb-4">
                        <XCircle className="w-6 h-6 text-[var(--status-danger-fg)]" />
                    </div>
                    <h3 className="text-foreground font-bold mb-1">Draft Quotes</h3>
                    <p className="text-3xl font-black text-foreground tabular-nums">{data.draft}</p>
                    <p className="text-xs text-muted-foreground font-medium">In-progress work</p>
                </Card>
            </div>
        </div>
    );
}

function MetricCard({ title, value, subvalue, icon, trend, trendUp }: any) {
    return (
        <Card className="border border-border shadow-sm rounded-3xl overflow-hidden group hover:border-primary/40 transition-colors bg-card">
            <CardContent className="p-6">
                <div className="flex justify-between items-start mb-4">
                    <div className="w-12 h-12 rounded-2xl bg-muted flex items-center justify-center">
                        {icon}
                    </div>
                    {trend && (
                        <div className={cn(
                            "flex items-center text-[10px] font-bold px-2 py-1 rounded-full",
                            trendUp ? "bg-[var(--status-success-bg)] text-[var(--status-success-fg)]" : "bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]"
                        )}>
                            {trendUp ? <ArrowUpRight className="w-3 h-3 mr-0.5" /> : <ArrowDownRight className="w-3 h-3 mr-0.5" />}
                            {trend}
                        </div>
                    )}
                </div>
                <h3 className="text-muted-foreground text-xs font-bold uppercase tracking-widest mb-1">{title}</h3>
                <p className="text-3xl font-black text-foreground mb-1 tabular-nums">{value}</p>
                <p className="text-xs text-muted-foreground font-bold tracking-tight">{subvalue}</p>
            </CardContent>
        </Card>
    );
}

function XCircle(props: Record<string, unknown>) {
    return (
        <svg
            {...props}
            xmlns="http://www.w3.org/2000/svg"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            <circle cx="12" cy="12" r="10" />
            <path d="m15 9-6 6" />
            <path d="m9 9 6 6" />
        </svg>
    )
}
