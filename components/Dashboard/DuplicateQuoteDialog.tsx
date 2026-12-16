'use client';

import { useState, useEffect } from 'react';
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
import { Loader2, Copy } from 'lucide-react';
import { PipedriveSearchableDropdown } from '@/components/ui/PipedriveSearchableDropdown';
import { projectPrimaryButton } from '@/components/Project/ProjectPrimitives';

interface DuplicateQuoteDialogProps {
    isOpen: boolean;
    onClose: () => void;
    onDuplicate: (
        clientName: string,
        clientCompany: string,
        projectName: string,
        pipedrivePersonId?: number | null,
        pipedriveOrgId?: number | null
    ) => Promise<void>;
    initialClientName?: string;
    initialClientCompany?: string;
    initialProjectName?: string;
}

export default function DuplicateQuoteDialog({
    isOpen,
    onClose,
    onDuplicate,
    initialClientName = '',
    initialClientCompany = '',
    initialProjectName = '',
}: DuplicateQuoteDialogProps) {
    const [clientName, setClientName] = useState(initialClientName);
    const [clientCompany, setClientCompany] = useState(initialClientCompany);
    const [projectName, setProjectName] = useState(initialProjectName);
    const [pipedrivePersonId, setPipedrivePersonId] = useState<number | null>(null);
    const [pipedriveOrgId, setPipedriveOrgId] = useState<number | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        if (isOpen) {
            setClientName(initialClientName);
            setClientCompany(initialClientCompany);
            setProjectName(initialProjectName);
            setPipedrivePersonId(null);
            setPipedriveOrgId(null);
        }
    }, [isOpen, initialClientName, initialClientCompany, initialProjectName]);

    const handleConfirm = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        try {
            await onDuplicate(clientName, clientCompany, projectName, pipedrivePersonId, pipedriveOrgId);
            onClose();
        } catch (error) {
            console.error('Duplication failed', error);
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && !isSubmitting && onClose()}>
            <DialogContent className="sm:max-w-[460px] p-0 gap-0 overflow-hidden" showCloseButton={!isSubmitting}>
                <DialogHeader className="px-6 pt-5 pb-4 border-b border-border">
                    <DialogTitle className="text-base font-semibold text-foreground flex items-center gap-2">
                        <Copy className="size-4 text-[var(--q2c-action,#0062b8)]" aria-hidden="true" />
                        Duplicate Quote
                    </DialogTitle>
                    <DialogDescription className="text-xs text-muted-foreground">
                        Create an independent copy of this quote and assign its target project and customer details.
                    </DialogDescription>
                </DialogHeader>

                <form onSubmit={handleConfirm}>
                    <div className="px-6 py-4 space-y-4">
                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-foreground" htmlFor="duplicate-project-name">
                                Project Name
                            </label>
                            <Input
                                id="duplicate-project-name"
                                value={projectName}
                                onChange={(e) => setProjectName(e.target.value)}
                                placeholder="e.g. Office Renovation"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-foreground">
                                Company
                            </label>
                            <PipedriveSearchableDropdown
                                type="organization"
                                value={clientCompany}
                                onSelect={(item) => {
                                    setClientCompany(item.name);
                                    setPipedriveOrgId(item.pipedriveId || null);
                                }}
                                placeholder="Search or enter company..."
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-foreground">
                                Client Contact
                            </label>
                            <PipedriveSearchableDropdown
                                type="person"
                                value={clientName}
                                onSelect={(item) => {
                                    setClientName(item.name);
                                    setPipedrivePersonId(item.pipedriveId || null);
                                }}
                                placeholder="Search or enter contact..."
                            />
                        </div>
                    </div>

                    <DialogFooter className="px-6 py-3.5 border-t border-border bg-muted/30 gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isSubmitting}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            size="sm"
                            disabled={isSubmitting}
                            className={projectPrimaryButton}
                        >
                            {isSubmitting ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
                            Duplicate Quote
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
