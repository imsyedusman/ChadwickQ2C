'use client';

import { useState, useEffect } from 'react';
import { Loader2, CircleAlert } from 'lucide-react';
import { toast } from 'sonner';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { PipedriveSearchableDropdown } from '@/components/ui/PipedriveSearchableDropdown';
import { projectPrimaryButton } from '@/components/Project/ProjectPrimitives';

export interface ProjectFormValues {
    id?: string;
    projectName: string;
    clientName: string;
    companyName: string;
    projectReference: string;
    projectDescription: string;
    projectStatus: string;
}

interface ProjectFormDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    mode: 'create' | 'edit';
    initialValues?: Partial<ProjectFormValues> | null;
    onSaved: (project?: any) => void;
}

export default function ProjectFormDialog({
    open,
    onOpenChange,
    mode,
    initialValues,
    onSaved,
}: ProjectFormDialogProps) {
    const [projectName, setProjectName] = useState('');
    const [clientName, setClientName] = useState('');
    const [companyName, setCompanyName] = useState('');
    const [projectReference, setProjectReference] = useState('');
    const [projectDescription, setProjectDescription] = useState('');
    const [projectStatus, setProjectStatus] = useState('Budget');
    const [pipedriveDealId, setPipedriveDealId] = useState<number | null>(null);
    const [pipedrivePersonId, setPipedrivePersonId] = useState<number | null>(null);
    const [pipedriveOrgId, setPipedriveOrgId] = useState<number | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (open) {
            setProjectName(initialValues?.projectName || '');
            setClientName(initialValues?.clientName || '');
            setCompanyName(initialValues?.companyName || '');
            setProjectReference(initialValues?.projectReference || '');
            setProjectDescription(initialValues?.projectDescription || '');
            setProjectStatus(initialValues?.projectStatus || 'Budget');
            setPipedriveDealId(null);
            setPipedrivePersonId(null);
            setPipedriveOrgId(null);
            setError(null);
        }
    }, [open, initialValues]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmedName = projectName.trim();
        if (!trimmedName && !pipedriveDealId) {
            setError('Enter a project name to continue.');
            return;
        }

        setSubmitting(true);
        setError(null);

        try {
            if (mode === 'create') {
                const res = await fetch('/api/projects', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        projectName: trimmedName,
                        clientName: clientName.trim() || null,
                        companyName: companyName.trim() || null,
                        projectReference: projectReference.trim() || null,
                        projectDescription: projectDescription.trim() || null,
                        projectStatus,
                        pipedrive_deal_id: pipedriveDealId || undefined,
                        pipedrive_person_id: pipedrivePersonId || undefined,
                        pipedrive_org_id: pipedriveOrgId || undefined,
                    }),
                });

                const data = await res.json().catch(() => ({}));
                if (!res.ok) {
                    throw new Error(data.error || 'Could not create project');
                }
                toast.success('Project created');
                onSaved(data);
                onOpenChange(false);
            } else if (initialValues?.id) {
                const res = await fetch(`/api/projects/${initialValues.id}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        projectName: trimmedName,
                        clientName: clientName.trim() || null,
                        companyName: companyName.trim() || null,
                        projectReference: projectReference.trim() || null,
                        projectDescription: projectDescription.trim() || null,
                        projectStatus,
                    }),
                });

                const data = await res.json().catch(() => ({}));
                if (!res.ok) {
                    throw new Error(data.error || 'Could not update project');
                }
                toast.success('Project updated');
                onSaved(data);
                onOpenChange(false);
            }
        } catch (err: any) {
            setError(err?.message || 'Something went wrong while saving.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
            <DialogContent className="sm:max-w-[540px] max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden" showCloseButton={!submitting}>
                <DialogHeader className="px-6 pt-5 pb-4 border-b border-border shrink-0">
                    <DialogTitle className="text-base font-semibold text-foreground">
                        {mode === 'create' ? 'New Project' : 'Edit Project'}
                    </DialogTitle>
                    <DialogDescription className="text-xs text-muted-foreground">
                        {mode === 'create'
                            ? 'Create a project manually or search Pipedrive to link an existing deal, company, or contact.'
                            : 'Update project details, customer information, or commercial status.'}
                    </DialogDescription>
                </DialogHeader>

                <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
                    <div className="px-6 py-4 space-y-4 overflow-y-auto">
                        {error && (
                            <div
                                role="alert"
                                className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                            >
                                <CircleAlert className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
                                <span>{error}</span>
                            </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_140px] gap-3">
                            <div className="space-y-1.5">
                                <label htmlFor="project-form-name" className="text-xs font-medium text-foreground">
                                    Project Name <span className="text-destructive">*</span>
                                </label>
                                {mode === 'create' ? (
                                    <PipedriveSearchableDropdown
                                        type="deal"
                                        value={projectName}
                                        onSelect={(item) => {
                                            setProjectName(item.name);
                                            setPipedriveDealId(item.pipedriveId || null);
                                            if (error) setError(null);
                                        }}
                                        placeholder="Search Pipedrive deals or enter name..."
                                    />
                                ) : (
                                    <Input
                                        id="project-form-name"
                                        value={projectName}
                                        onChange={(e) => {
                                            setProjectName(e.target.value);
                                            if (error) setError(null);
                                        }}
                                        placeholder="e.g. Westfield Stage 2"
                                        required
                                    />
                                )}
                            </div>

                            <div className="space-y-1.5">
                                <label htmlFor="project-form-status" className="text-xs font-medium text-foreground">
                                    Status
                                </label>
                                <Select value={projectStatus} onValueChange={setProjectStatus}>
                                    <SelectTrigger id="project-form-status" className="w-full h-9">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="Budget">Budget</SelectItem>
                                        <SelectItem value="Tender">Tender</SelectItem>
                                        <SelectItem value="Live">Live</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                                <label htmlFor="project-form-company" className="text-xs font-medium text-foreground">
                                    Company
                                </label>
                                {mode === 'create' ? (
                                    <PipedriveSearchableDropdown
                                        type="organization"
                                        value={companyName}
                                        onSelect={(item) => {
                                            setCompanyName(item.name);
                                            setPipedriveOrgId(item.pipedriveId || null);
                                        }}
                                        placeholder="Search or enter company..."
                                    />
                                ) : (
                                    <Input
                                        id="project-form-company"
                                        value={companyName}
                                        onChange={(e) => setCompanyName(e.target.value)}
                                        placeholder="e.g. ABC Electrical"
                                    />
                                )}
                            </div>

                            <div className="space-y-1.5">
                                <label htmlFor="project-form-client" className="text-xs font-medium text-foreground">
                                    Client Contact
                                </label>
                                {mode === 'create' ? (
                                    <PipedriveSearchableDropdown
                                        type="person"
                                        value={clientName}
                                        onSelect={(item) => {
                                            setClientName(item.name);
                                            setPipedrivePersonId(item.pipedriveId || null);
                                        }}
                                        placeholder="Search or enter contact..."
                                    />
                                ) : (
                                    <Input
                                        id="project-form-client"
                                        value={clientName}
                                        onChange={(e) => setClientName(e.target.value)}
                                        placeholder="e.g. Jane Smith"
                                    />
                                )}
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <label htmlFor="project-form-reference" className="text-xs font-medium text-foreground">
                                Project Reference
                            </label>
                            <Input
                                id="project-form-reference"
                                value={projectReference}
                                onChange={(e) => setProjectReference(e.target.value)}
                                placeholder="Internal reference or tender number"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <label htmlFor="project-form-description" className="text-xs font-medium text-foreground">
                                Scope / Notes
                            </label>
                            <Textarea
                                id="project-form-description"
                                value={projectDescription}
                                onChange={(e) => setProjectDescription(e.target.value)}
                                placeholder="High-level project scope or commercial notes..."
                                className="min-h-[84px] resize-y"
                            />
                        </div>
                    </div>

                    <DialogFooter className="px-6 py-3.5 border-t border-border bg-muted/30 shrink-0 gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onOpenChange(false)}
                            disabled={submitting}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            size="sm"
                            disabled={submitting}
                            className={projectPrimaryButton}
                        >
                            {submitting && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                            {mode === 'create' ? 'Create Project' : 'Save Changes'}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
