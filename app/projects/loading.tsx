import { ProjectPageShell, ProjectsTableSkeleton } from '@/components/Project/ProjectPrimitives';

export default function ProjectsLoading() {
    return (
        <ProjectPageShell>
            <div className="mb-5 flex items-center justify-between gap-4">
                <div className="space-y-1.5">
                    <div aria-hidden="true" className="h-7 w-40 rounded bg-muted motion-safe:animate-pulse" />
                    <div aria-hidden="true" className="h-4 w-72 max-w-full rounded bg-muted/70 motion-safe:animate-pulse" />
                </div>
                <div aria-hidden="true" className="h-9 w-32 rounded-md bg-muted motion-safe:animate-pulse" />
            </div>
            <div className="rounded-xl border border-border bg-card overflow-hidden">
                <div aria-hidden="true" className="h-14 border-b border-border bg-muted/30" />
                <ProjectsTableSkeleton rows={8} />
            </div>
        </ProjectPageShell>
    );
}
