'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { adminContainer } from '@/lib/admin-layout';
import { useSession, signOut } from 'next-auth/react';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import {
    LogOut,
    User,
    Shield,
    ChevronDown,
    Briefcase,
    Settings,
    Menu,
    X,
    Search,
    Boxes,
    Command,
    Sun,
    Moon,
    Monitor,
} from 'lucide-react';
import { useState, useEffect } from 'react';
import { useTheme } from '@/components/Shared/ThemeProvider';
import type { ThemePreference } from '@/lib/theme-preference';

const workGuruSoonBadge = (
    <span className="rounded border border-border bg-muted px-1 py-0.5 text-[10px] font-medium leading-none text-muted-foreground">
        Soon
    </span>
);

const QUICK_THEMES: ReadonlyArray<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
    { value: 'system', label: 'System', icon: Monitor },
];

export default function Navbar() {
    const pathname = usePathname();
    const { data: session } = useSession();
    const { themePreference, setThemePreference } = useTheme();
    const user = session?.user as { name?: string | null; email?: string | null; role?: string } | undefined;
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [hiddenForNewWorkspace, setHiddenForNewWorkspace] = useState(false);

    const [isMac, setIsMac] = useState(false);

    useEffect(() => {
        setIsMac(/Mac|iPhone|iPad/.test(window.navigator.platform));
    }, []);

    useEffect(() => {
        const handler = (e: Event) => {
            const detail = (e as CustomEvent<{ hidden?: boolean }>).detail;
            setHiddenForNewWorkspace(Boolean(detail?.hidden));
        };
        window.addEventListener('chadwick:navbar-visibility', handler);
        return () => window.removeEventListener('chadwick:navbar-visibility', handler);
    }, []);

    const isQuotePage = pathname?.startsWith('/quote');
    const isSettings = pathname?.startsWith('/settings');
    const isProjects = pathname?.startsWith('/projects');
    const isWorkGuru = pathname?.startsWith('/workguru-import');
    const isAdmin = pathname === '/admin' || pathname?.startsWith('/admin/');

    const getInitials = (name: string) => {
        return name
            .split(' ')
            .map(n => n[0])
            .join('')
            .toUpperCase()
            .substring(0, 2);
    };

    if (pathname === '/login' || pathname?.startsWith('/shared-quote/') || (isQuotePage && hiddenForNewWorkspace)) {
        return null;
    }

    return (
        <nav className={cn(
            "bg-card/95 backdrop-blur-sm border-b border-border sticky top-0 z-50 transition-all duration-300",
            isQuotePage ? "h-10" : "h-16"
        )}>
            <div className={cn(isAdmin ? adminContainer : "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8", "h-full")}>
                <div className="flex justify-between items-center h-full">
                    <div className="flex items-center gap-2 sm:gap-4">
                        <Link href="/projects" className="flex-shrink-0 flex items-center gap-2">
                            <Image
                                src="/chadwick-logo.svg"
                                alt="Chadwick Logo"
                                width={120}
                                height={40}
                                className={cn("w-auto transition-all", isQuotePage ? "h-6" : "h-8")}
                                priority
                                suppressHydrationWarning
                            />
                            {!isQuotePage && <span className="font-bold text-lg sm:text-xl text-foreground tracking-tight">Q2C</span>}
                        </Link>

                        {/* Desktop Nav - Hidden on Quote Pages */}
                        {!isQuotePage && (
                            <div className={cn("hidden ml-6 space-x-8", isAdmin ? "xl:flex" : "sm:flex")}>

                                <Link
                                    href="/projects"
                                    className={cn(
                                        "inline-flex items-center px-1 pt-1 border-b-2 text-sm font-medium transition-colors h-16 gap-2",
                                        isProjects
                                            ? "border-primary text-foreground"
                                            : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
                                    )}
                                >
                                    <Briefcase size={18} />
                                    Projects
                                </Link>
                                <Link
                                    href="/settings"
                                    className={cn(
                                        "inline-flex items-center px-1 pt-1 border-b-2 text-sm font-medium transition-colors h-16 gap-2",
                                        isSettings
                                            ? "border-primary text-foreground"
                                            : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
                                    )}
                                >
                                    <Settings size={18} />
                                    Settings
                                </Link>
                                <Link
                                    href="/workguru-import"
                                    className={cn(
                                        "inline-flex items-center px-1 pt-1 border-b-2 text-sm font-medium transition-colors h-16 gap-2",
                                        isWorkGuru
                                            ? "border-primary text-foreground"
                                            : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
                                    )}
                                >
                                    <Boxes size={18} />
                                    WorkGuru {workGuruSoonBadge}
                                </Link>
                                {user?.role === 'ADMIN' && (
                                    <Link
                                        href="/admin"
                                        className={cn(
                                            "inline-flex items-center px-1 pt-1 border-b-2 text-sm font-medium transition-colors h-16 gap-2",
                                            isAdmin
                                                ? "border-primary text-foreground"
                                                : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
                                        )}
                                    >
                                        <Shield size={18} />
                                        Admin
                                    </Link>
                                )}
                            </div>
                        )}

                        {/* Compact Nav - Inline Links for Quote Pages (Desktop) */}
                        {isQuotePage && (
                            <div className="hidden sm:flex items-center gap-4 ml-6 border-l border-border pl-6 h-4">

                                <Link
                                    href="/projects"
                                    className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                                >
                                    <Briefcase size={12} />
                                    Projects
                                </Link>
                                <Link
                                    href="/settings"
                                    className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                                >
                                    <Settings size={12} />
                                    Settings
                                </Link>
                                <Link
                                    href="/workguru-import"
                                    className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                                >
                                    <Boxes size={12} />
                                    WorkGuru {workGuruSoonBadge}
                                </Link>
                                {user?.role === 'ADMIN' && (
                                    <Link
                                        href="/admin"
                                        className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                                    >
                                        <Shield size={12} />
                                        Admin
                                    </Link>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="flex items-center gap-2">
                        {/* Search Button */}
                        <button
                            type="button"
                            onClick={() => window.dispatchEvent(new Event('open-command-palette'))}
                            className={cn(
                                "hidden sm:flex items-center gap-2 text-sm text-muted-foreground bg-muted/60 hover:bg-muted border border-border rounded-lg px-3 transition-colors",
                                isQuotePage ? "h-6 py-1" : "h-9 py-1.5 mr-2"
                            )}
                        >
                            <Search size={14} className="text-muted-foreground" />
                            <span className="font-medium mr-4">Search...</span>
                            <kbd className="hidden md:inline-flex h-5 items-center gap-1 rounded border border-border bg-card px-1.5 font-mono text-[10px] font-medium text-muted-foreground opacity-100">
                                {isMac ? <><Command size={10} aria-label="Command" />K</> : 'Ctrl K'}
                            </kbd>
                        </button>

                        <div className="flex-shrink-0">
                            {user && (
                                <DropdownMenu>
                                    <DropdownMenuTrigger className="focus:outline-none">
                                        <div className="flex items-center gap-2 group cursor-pointer">
                                            <div className={cn(
                                                "rounded-full bg-blue-100 dark:bg-blue-950/70 flex items-center justify-center text-xs font-bold text-blue-700 dark:text-blue-300 transition-all border border-blue-200 dark:border-blue-800/70 ring-0 group-hover:ring-2 group-hover:ring-primary/25",
                                                isQuotePage ? "h-6 w-6" : "h-9 w-9"
                                            )}>
                                                {getInitials(user.name || user.email || 'User')}
                                            </div>
                                            {!isQuotePage && (
                                                <div className={cn("hidden flex-col items-start mr-1", isAdmin ? "xl:flex" : "md:flex")}>
                                                    <span className={cn("text-sm font-semibold text-foreground leading-none mb-0.5", isAdmin && "max-w-36 truncate")}>
                                                        {user.name || 'User'}
                                                    </span>
                                                    <span className="text-[10px] font-bold text-primary bg-primary/10 px-1.5 py-0.5 rounded uppercase tracking-wider">
                                                        {user.role}
                                                    </span>
                                                </div>
                                            )}
                                            {!isQuotePage && <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-hover:text-foreground hidden sm:block" />}
                                        </div>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-60 mt-2 shadow-xl border-border rounded-xl">
                                        <DropdownMenuLabel className="font-normal">
                                            <div className="flex flex-col space-y-1">
                                                <p className="text-sm font-semibold leading-none text-popover-foreground">{user.name}</p>
                                                <p className="text-xs leading-none text-muted-foreground">{user.email}</p>
                                            </div>
                                        </DropdownMenuLabel>
                                        <DropdownMenuSeparator />
                                        <div className="px-2 py-1.5">
                                            <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">Appearance</p>
                                            <div
                                                role="group"
                                                aria-label="Theme preference"
                                                className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-0.5"
                                            >
                                                {QUICK_THEMES.map((item) => {
                                                    const Icon = item.icon;
                                                    const active = themePreference === item.value;
                                                    return (
                                                        <button
                                                            key={item.value}
                                                            type="button"
                                                            aria-pressed={active}
                                                            onClick={() => void setThemePreference(item.value)}
                                                            className={cn(
                                                                "flex items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors",
                                                                active
                                                                    ? "bg-card text-foreground shadow-xs"
                                                                    : "text-muted-foreground hover:text-foreground"
                                                            )}
                                                        >
                                                            <Icon className="size-3.5" aria-hidden="true" />
                                                            <span>{item.label}</span>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                        <DropdownMenuSeparator />
                                        <Link href="/profile">
                                            <DropdownMenuItem className="cursor-pointer rounded-lg py-2">
                                                <User className="mr-2 h-4 w-4 text-muted-foreground" />
                                                <span>Profile Settings</span>
                                            </DropdownMenuItem>
                                        </Link>
                                        <Link href="/settings">
                                            <DropdownMenuItem className="cursor-pointer rounded-lg py-2">
                                                <Settings className="mr-2 h-4 w-4 text-muted-foreground" />
                                                <span>Settings</span>
                                            </DropdownMenuItem>
                                        </Link>
                                        {user.role === 'ADMIN' && (
                                            <Link href="/admin">
                                                <DropdownMenuItem className="cursor-pointer rounded-lg py-2">
                                                    <Shield className="mr-2 h-4 w-4 text-muted-foreground" />
                                                    <span>Admin Panel</span>
                                                </DropdownMenuItem>
                                            </Link>
                                        )}
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                            className="text-destructive cursor-pointer focus:text-destructive focus:bg-destructive/10 rounded-lg py-2"
                                            onClick={() => signOut({ callbackUrl: '/login' })}
                                        >
                                            <LogOut className="mr-2 h-4 w-4" />
                                            <span>Log out</span>
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            )}
                        </div>

                        {/* Mobile Menu Button */}
                        {!isQuotePage && (
                            <button
                                type="button"
                                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                                aria-label={isMobileMenuOpen ? "Close application navigation" : "Open application navigation"}
                                aria-expanded={isMobileMenuOpen}
                                className={cn("p-2 text-muted-foreground hover:bg-muted rounded-lg transition-colors ml-1", isAdmin ? "xl:hidden" : "sm:hidden")}
                            >
                                {isMobileMenuOpen ? <X size={24} /> : <Menu size={24} />}
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Mobile Navigation Drawer */}
            {isMobileMenuOpen && !isQuotePage && (
                <div className={cn("absolute top-16 left-0 right-0 bg-card border-b border-border shadow-xl z-50 animate-in slide-in-from-top-4 duration-200", isAdmin ? "xl:hidden" : "sm:hidden")}>
                    <div className="px-4 py-6 space-y-3">

                        <Link
                            href="/projects"
                            onClick={() => setIsMobileMenuOpen(false)}
                            className={cn(
                                "flex items-center gap-4 px-4 py-3 rounded-xl font-bold transition-all",
                                isProjects ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                            )}
                        >
                            <Briefcase size={20} />
                            Projects
                        </Link>
                        <Link
                            href="/settings"
                            onClick={() => setIsMobileMenuOpen(false)}
                            className={cn(
                                "flex items-center gap-4 px-4 py-3 rounded-xl font-bold transition-all",
                                isSettings ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                            )}
                        >
                            <Settings size={20} />
                            Settings
                        </Link>
                        <Link
                            href="/workguru-import"
                            onClick={() => setIsMobileMenuOpen(false)}
                            className={cn(
                                "flex items-center gap-4 px-4 py-3 rounded-xl font-bold transition-all",
                                isWorkGuru ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                            )}
                        >
                            <Boxes size={20} />
                            WorkGuru Import {workGuruSoonBadge}
                        </Link>
                        {user?.role === 'ADMIN' && (
                            <Link
                                href="/admin"
                                onClick={() => setIsMobileMenuOpen(false)}
                                className={cn(
                                    "flex items-center gap-4 px-4 py-3 rounded-xl font-bold transition-all",
                                    isAdmin ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                                )}
                            >
                                <Shield size={20} />
                                Admin Panel
                            </Link>
                        )}
                    </div>
                </div>
            )}
        </nav>
    );
}
