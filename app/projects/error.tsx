'use client';

import { ProjectErrorState, ProjectPageShell } from '@/components/Project/ProjectPrimitives';

export default function ProjectsError({ reset }: { reset: () => void }) {
    return (
        <ProjectPageShell>
            <header className="mb-5">
                <h1 className="text-2xl leading-8 font-semibold tracking-tight text-foreground sm:text-[28px] sm:leading-9">
                    Projects
                </h1>
            </header>
            <div className="rounded-xl border border-border bg-card">
                <ProjectErrorState
                    title="Projects could not be loaded"
                    description="An unexpected error occurred while loading your projects. Try reloading the view."
                    onRetry={reset}
                />
            </div>
        </ProjectPageShell>
    );
}
