import { ReactNode } from 'react';

interface SidebarCardProps {
    title: string;
    children: ReactNode;
    className?: string; // Allow extra styling if needed
}

export default function SidebarCard({ title, children, className = '' }: SidebarCardProps) {
    return (
        <div className={`bg-card border border-border rounded-lg shadow-sm overflow-hidden ${className}`}>
            <div className="bg-muted/50 px-3 py-2 border-b border-border">
                <h3 className="text-xs font-semibold text-foreground/85 uppercase tracking-wide">{title}</h3>
            </div>
            <div className="p-3">
                {children}
            </div>
        </div>
    );
}
