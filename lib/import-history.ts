interface ImportRecord {
  id: string;
  filename: string;
  brand: string | null;
  userId: string | null;
  timestamp: Date;
  itemsCreated: number;
  itemsUpdated: number;
  fieldsChangedCount: number;
  status: string;
}

const sameSittingMs = 10 * 60 * 1000;

/** Uploads are posted in 500-row batches, each with its own record. Expects newest first. */
export function groupImports<T extends ImportRecord>(records: readonly T[]) {
  const groups: (T & { batches: number })[] = [];
  let earliest = 0;
  for (const record of records) {
    const last = groups[groups.length - 1];
    if (last && last.filename === record.filename && last.brand === record.brand && last.userId === record.userId
        && earliest - record.timestamp.getTime() <= sameSittingMs) {
      last.batches++;
      last.itemsCreated += record.itemsCreated;
      last.itemsUpdated += record.itemsUpdated;
      last.fieldsChangedCount += record.fieldsChangedCount;
      if (record.status !== 'SUCCESS') last.status = record.status;
    } else {
      groups.push({ ...record, batches: 1 });
    }
    earliest = record.timestamp.getTime();
  }
  return groups;
}
