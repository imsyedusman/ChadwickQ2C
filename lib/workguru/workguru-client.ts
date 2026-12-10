/**
 * WorkGuru Safe Read-Only Verification & Metadata Client (Phase 1)
 * 
 * Strictly read-only: no project creation or mutating requests are ever executed.
 * Connects securely server-side using WORKGURU_API_KEY and WORKGURU_API_SECRET.
 */
import { 
    WorkGuruClientSummary, 
    WorkGuruUserSummary, 
    WorkGuruWarehouseSummary, 
    WorkGuruVerificationResult 
} from './types';

const BASE_URL = 'https://api.workguru.io';

export class WorkGuruReadClient {
    private token: string | null = null;
    private apiKey: string | null = null;
    private apiSecret: string | null = null;

    constructor() {
        this.apiKey = process.env.WORKGURU_API_KEY || null;
        this.apiSecret = process.env.WORKGURU_API_SECRET || null;
    }

    public isConfigured(): boolean {
        return Boolean(this.apiKey && this.apiSecret);
    }

    private async authenticate(): Promise<boolean> {
        if (!this.apiKey || !this.apiSecret) {
            return false;
        }

        try {
            const url = `${BASE_URL}/api/ClientTokenAuth/Authenticate/api/client/v1/tokenauth`;
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 8000);

            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Accept': 'application/json',
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    apiKey: this.apiKey,
                    secret: this.apiSecret,
                }),
                signal: controller.signal
            });
            clearTimeout(timeoutId);

            if (!response.ok) {
                return false;
            }

            const data = await response.json();
            const token = data?.accessToken;
            if (token && typeof token === 'string') {
                this.token = token;
                return true;
            }
            return false;
        } catch (error) {
            console.warn('[WorkGuru Client] Authentication failed:', error instanceof Error ? error.message : error);
            return false;
        }
    }

    private async getAuthHeader(): Promise<Record<string, string> | null> {
        if (!this.token) {
            const ok = await this.authenticate();
            if (!ok) return null;
        }
        return {
            Authorization: `Bearer ${this.token}`,
            'Content-Type': 'application/json'
        };
    }

    /**
     * Checks if a project number already exists in WorkGuru (read-only).
     */
    public async checkProjectNumber(projectNumber: string): Promise<{ exists: boolean; projectId?: number } | null> {
        if (!this.isConfigured()) return null;

        try {
            const headers = await this.getAuthHeader();
            if (!headers) return null;

            const url = `${BASE_URL}/api/services/app/Project/GetProjectIdByNumber?projectNumber=${encodeURIComponent(projectNumber.trim())}`;
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 6000);

            const response = await fetch(url, {
                headers,
                signal: controller.signal
            });
            clearTimeout(timeoutId);

            if (!response.ok) return null;

            const data = await response.json();
            const result = data?.result;
            if (result && result > 0) {
                return { exists: true, projectId: result };
            }
            return { exists: false };
        } catch (error) {
            console.warn(`[WorkGuru Client] Failed to check project ${projectNumber}:`, error);
            return null;
        }
    }

    /**
     * Checks if a project group number exists in WorkGuru (read-only).
     */
    public async checkProjectGroup(groupNumber: string): Promise<{ exists: boolean; groupId?: number; groupName?: string } | null> {
        if (!this.isConfigured()) return null;

        try {
            const headers = await this.getAuthHeader();
            if (!headers) return null;

            const url = `${BASE_URL}/api/services/app/ProjectGroup/GetProjectGroupByName?name=${encodeURIComponent(groupNumber.trim())}`;
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 6000);

            const response = await fetch(url, {
                headers,
                signal: controller.signal
            });
            clearTimeout(timeoutId);

            if (!response.ok) return null;

            const data = await response.json();
            const result = data?.result;
            if (result && (result.id || result.Id)) {
                return {
                    exists: true,
                    groupId: result.id || result.Id,
                    groupName: result.name || result.Name
                };
            }
            return { exists: false };
        } catch (error) {
            console.warn(`[WorkGuru Client] Failed to check project group ${groupNumber}:`, error);
            return null;
        }
    }

    /**
     * Batch verification of proposed project numbers and project group.
     */
    public async verifyImportBatch(groupNumber: string, projectNumbers: string[]): Promise<WorkGuruVerificationResult> {
        if (!this.isConfigured()) {
            return {
                isConfigured: false,
                status: 'UNCONFIGURED',
                message: 'WorkGuru is not connected. Duplicate check against WorkGuru is unverified.'
            };
        }

        try {
            const groupCheck = await this.checkProjectGroup(groupNumber);
            const duplicateNumbers: string[] = [];

            for (const pNum of projectNumbers) {
                const pCheck = await this.checkProjectNumber(pNum);
                if (pCheck?.exists) {
                    duplicateNumbers.push(pNum);
                }
            }

            if (duplicateNumbers.length > 0) {
                return {
                    isConfigured: true,
                    status: 'FAILED',
                    message: `Found ${duplicateNumbers.length} conflicting project number(s) in WorkGuru.`,
                    details: {
                        groupExists: groupCheck?.exists ?? false,
                        existingProjectNumbers: duplicateNumbers,
                        matchedGroupName: groupCheck?.groupName
                    }
                };
            }

            return {
                isConfigured: true,
                status: 'VERIFIED',
                message: groupCheck?.exists 
                    ? `Project Group ${groupNumber} verified in WorkGuru. All project numbers available.`
                    : `Project Group ${groupNumber} is new. All project numbers available.`,
                details: {
                    groupExists: groupCheck?.exists ?? false,
                    existingProjectNumbers: [],
                    matchedGroupName: groupCheck?.groupName
                }
            };
        } catch (error) {
            return {
                isConfigured: true,
                status: 'UNVERIFIED',
                message: `WorkGuru verification error: ${error instanceof Error ? error.message : String(error)}`
            };
        }
    }

    /**
     * Fetches WorkGuru customers for combobox selection (read-only).
     */
    public async getClients(searchTerm?: string): Promise<WorkGuruClientSummary[]> {
        if (!this.isConfigured()) return [];

        try {
            const headers = await this.getAuthHeader();
            if (!headers) return [];

            const url = searchTerm && searchTerm.trim().length > 0
                ? `${BASE_URL}/api/services/app/Client/GetClientsByFilter?name=${encodeURIComponent(searchTerm.trim())}`
                : `${BASE_URL}/api/services/app/Client/GetAllClientNamesAndIds`;

            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 8000);

            const response = await fetch(url, { headers, signal: controller.signal });
            clearTimeout(timeoutId);

            if (!response.ok) return [];

            const data = await response.json();
            const rawList = Array.isArray(data) ? data : (data?.result || []);
            
            return rawList
                .map((c: any) => ({
                    id: Number(c.id || c.Id),
                    name: String(c.name || c.Name || c.clientName || '').trim()
                }))
                .filter((c: WorkGuruClientSummary) => c.id && c.name.length > 0)
                .sort((a: WorkGuruClientSummary, b: WorkGuruClientSummary) => a.name.localeCompare(b.name));
        } catch (error) {
            console.warn('[WorkGuru Client] Failed to fetch clients:', error);
            return [];
        }
    }

    /**
     * Fetches WorkGuru users for Project Manager combobox selection (read-only).
     */
    public async getUsers(): Promise<WorkGuruUserSummary[]> {
        if (!this.isConfigured()) return [];

        try {
            const headers = await this.getAuthHeader();
            if (!headers) return [];

            const url = `${BASE_URL}/api/services/app/UserSharedExternal/GetAllUsers`;
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 8000);

            const response = await fetch(url, { headers, signal: controller.signal });
            clearTimeout(timeoutId);

            if (!response.ok) return [];

            const data = await response.json();
            const rawList = Array.isArray(data) ? data : (data?.result || []);

            return rawList
                .map((u: any) => {
                    const fullName = u.name || u.Name || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.userName || 'Unnamed User';
                    return {
                        id: Number(u.id || u.Id),
                        name: String(fullName).trim(),
                        email: u.emailAddress || u.email || undefined
                    };
                })
                .filter((u: WorkGuruUserSummary) => u.id && u.name.length > 0)
                .sort((a: WorkGuruUserSummary, b: WorkGuruUserSummary) => a.name.localeCompare(b.name));
        } catch (error) {
            console.warn('[WorkGuru Client] Failed to fetch users:', error);
            return [];
        }
    }

    /**
     * Fetches WorkGuru warehouses to resolve Smithfield (read-only).
     */
    public async getWarehouses(): Promise<WorkGuruWarehouseSummary[]> {
        if (!this.isConfigured()) return [];

        try {
            const headers = await this.getAuthHeader();
            if (!headers) return [];

            const url = `${BASE_URL}/api/services/app/Warehouse/GetAllWarehouses`;
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 8000);

            const response = await fetch(url, { headers, signal: controller.signal });
            clearTimeout(timeoutId);

            if (!response.ok) return [];

            const data = await response.json();
            const rawList = Array.isArray(data) ? data : (data?.result || []);

            return rawList
                .map((w: any) => ({
                    id: Number(w.id || w.Id),
                    name: String(w.name || w.Name || '').trim(),
                    isDefault: Boolean(w.isDefault || w.IsDefault)
                }))
                .filter((w: WorkGuruWarehouseSummary) => w.id && w.name.length > 0);
        } catch (error) {
            console.warn('[WorkGuru Client] Failed to fetch warehouses:', error);
            return [];
        }
    }

    /**
     * Tries to fetch live template definition from WorkGuru (read-only).
     */
    public async getProjectTemplate(templateName: string): Promise<any | null> {
        if (!this.isConfigured()) return null;

        try {
            const headers = await this.getAuthHeader();
            if (!headers) return null;

            const url = `${BASE_URL}/api/services/app/ProjectTemplate/GetTemplateByName?templateName=${encodeURIComponent(templateName.trim())}`;
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 6000);

            const response = await fetch(url, { headers, signal: controller.signal });
            clearTimeout(timeoutId);

            if (!response.ok) return null;

            const data = await response.json();
            return data?.result || data;
        } catch (error) {
            console.warn(`[WorkGuru Client] Could not fetch live template ${templateName}:`, error);
            return null;
        }
    }
}

export const workGuruReadClient = new WorkGuruReadClient();
