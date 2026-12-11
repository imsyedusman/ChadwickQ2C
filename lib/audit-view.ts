interface AuditRow {
  id: string;
  userId: string | null;
  action: string;
  entity: string | null;
  entityId: string | null;
  details: string | null;
  timestamp: Date;
}

interface AuditUser {
  id: string;
  name: string | null;
  email: string | null;
  role: { name: string } | null;
}

function parseDetails(details: string | null): unknown {
  if (!details) return null;
  try {
    return JSON.parse(details);
  } catch {
    return details;
  }
}

/** AuditLog has no user relation; this shapes each row as the audit page reads it. */
export function toAuditView(log: AuditRow, users: readonly AuditUser[]) {
  const user = users.find(candidate => candidate.id === log.userId);
  return {
    id: log.id,
    action: log.action,
    entityType: log.entity ?? 'SYSTEM',
    entityId: log.entityId ?? '',
    metadata: parseDetails(log.details),
    createdAt: log.timestamp,
    user: user
      ? { name: user.name, email: user.email ?? '', role: { name: user.role?.name ?? 'NONE' } }
      : { name: 'System', email: '', role: { name: 'SYSTEM' } },
  };
}
