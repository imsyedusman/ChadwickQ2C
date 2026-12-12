import { ACCESSORY_MAP } from './automation-rules';
import type { AutomationPair, ManufacturerRelation } from './technical-evidence';
import type { PrismaClient } from '@prisma/client';

/**
 * Read-only bridge between the automation rules and manufacturer relationships. It reads the accessory map, pairing
 * rules and synchronised relationships. It has no write path and never edits a rule.
 */
export function automationAccessoryPairs(parents: readonly { partNumber: string | null; productFrame: string | null }[]): AutomationPair[] {
  const pairs: AutomationPair[] = [];
  for (const parent of parents) {
    const frame = parent.productFrame && Object.prototype.hasOwnProperty.call(ACCESSORY_MAP, parent.productFrame) ? ACCESSORY_MAP[parent.productFrame as keyof typeof ACCESSORY_MAP] : null;
    if (!frame || !parent.partNumber) continue;
    pairs.push({ parent: parent.partNumber, accessory: frame.shield, rule: `ACCESSORY_MAP ${parent.productFrame} shield` });
    pairs.push({ parent: parent.partNumber, accessory: frame.handle, rule: `ACCESSORY_MAP ${parent.productFrame} handle` });
  }
  return pairs;
}

const jsonKinds: Record<string, string> = { accessories: 'ACCESSORY', mandatory: 'REQUIRED' };

export async function readAutomationCrossCheckInputs(db: Pick<PrismaClient, 'catalogItem' | 'pairingRule' | 'manufacturerProduct' | 'productRelationship'>) {
  const [frames, pairingRules] = await Promise.all([
    db.catalogItem.findMany({ where: { productFrame: { in: Object.keys(ACCESSORY_MAP) } }, select: { partNumber: true, productFrame: true }, take: 2000 }),
    db.pairingRule.findMany({ select: { inputPartNumber: true, outputPartNumber: true }, take: 5000 }),
  ]);
  const pairs = [
    ...automationAccessoryPairs(frames),
    ...pairingRules.map(rule => ({ parent: rule.inputPartNumber, accessory: rule.outputPartNumber, rule: 'Pairing rule' })),
  ];
  const parents = [...new Set(pairs.map(pair => pair.parent))];
  const [typed, products] = await Promise.all([
    db.productRelationship.findMany({ where: { product: { partNumber: { in: parents } } }, select: { kind: true, targetPartNumber: true, product: { select: { partNumber: true } } }, take: 20000 }),
    db.manufacturerProduct.findMany({ where: { partNumber: { in: parents } }, select: { partNumber: true, specifications: true }, take: 5000 }),
  ]);
  const relations: ManufacturerRelation[] = typed.map(row => ({ parent: row.product.partNumber, target: row.targetPartNumber, kind: row.kind }));
  for (const product of products) {
    const list = (product.specifications as { schneider?: { relationships?: { kind?: string; targetReference?: string }[] } } | null)?.schneider?.relationships;
    for (const item of Array.isArray(list) ? list : []) {
      if (item?.kind && item.targetReference && jsonKinds[item.kind]) relations.push({ parent: product.partNumber, target: item.targetReference, kind: jsonKinds[item.kind] });
    }
  }
  return { pairs, relations };
}
