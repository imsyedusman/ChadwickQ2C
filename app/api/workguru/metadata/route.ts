import { NextResponse } from 'next/server';
import { workGuruReadClient } from '@/lib/workguru/workguru-client';

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const search = searchParams.get('search') || '';
        const type = searchParams.get('type'); // 'clients' | 'users' | 'warehouses' | undefined (all)

        const isConfigured = workGuruReadClient.isConfigured();

        if (!isConfigured) {
            return NextResponse.json({
                success: true,
                isConfigured: false,
                message: 'WorkGuru is not connected. Enter client and project details manually or verify offline.',
                clients: [],
                users: [],
                warehouses: [],
                smithfieldWarehouse: null
            });
        }

        if (type === 'clients') {
            const clients = await workGuruReadClient.getClients(search);
            return NextResponse.json({
                success: true,
                isConfigured: true,
                clients
            });
        }

        if (type === 'users') {
            const users = await workGuruReadClient.getUsers();
            return NextResponse.json({
                success: true,
                isConfigured: true,
                users
            });
        }

        // Full metadata bundle for initial load
        const [clients, users, warehouses] = await Promise.all([
            workGuruReadClient.getClients(),
            workGuruReadClient.getUsers(),
            workGuruReadClient.getWarehouses()
        ]);

        const smithfieldWarehouse = warehouses.find(
            w => w.name.trim().toLowerCase() === 'smithfield'
        ) || null;

        return NextResponse.json({
            success: true,
            isConfigured: true,
            clients,
            users,
            warehouses,
            smithfieldWarehouse
        });
    } catch (error) {
        console.error('[API /api/workguru/metadata] Error fetching metadata:', error);
        return NextResponse.json({
            success: false,
            isConfigured: false,
            error: error instanceof Error ? error.message : 'Error querying WorkGuru metadata',
            clients: [],
            users: [],
            warehouses: [],
            smithfieldWarehouse: null
        });
    }
}
