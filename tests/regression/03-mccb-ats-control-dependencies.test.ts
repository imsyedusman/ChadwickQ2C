import test from 'node:test';
import assert from 'node:assert/strict';
import { assertIsolatedEnvironment } from './helpers/in-memory-prisma';
import {
  ACCESSORY_MAP,
  getAccessoryType,
  getAccessoryFrame,
  ATS_BREAKER_GROUPS,
  ATS_ACCESSORIES,
  GENERAL_CONTROL_SKUS,
  GENERAL_CONTROL_WIRING_MAP,
  CONTROL_WIRING_CONTACTORS,
  POWER_METER_DEPENDENCIES,
  SYSTEM_RULES,
} from '@/lib/automation';

test('Phase 0 Isolation check', () => {
  assertIsolatedEnvironment();
});

test('MCCB Accessories: frame mappings and reverse SKU lookups are deterministic', () => {
  assert.deepEqual(ACCESSORY_MAP['NSX100-250'], { shield: 'LV429517', handle: 'LV429338T' });
  assert.deepEqual(ACCESSORY_MAP['NSX400-630'], { shield: 'LV432593', handle: 'LV432598T' });
  assert.deepEqual(ACCESSORY_MAP['NS630b-1600'], { shield: '33628', handle: '33873' });

  assert.equal(getAccessoryType('LV429338T'), 'HANDLE');
  assert.equal(getAccessoryType('LV432593'), 'SHIELD');
  assert.equal(getAccessoryType('33873'), 'HANDLE');
  assert.equal(getAccessoryType('33628'), 'SHIELD');
  assert.equal(getAccessoryType('UNKNOWN-SKU'), 'NONE');

  assert.equal(getAccessoryFrame('LV429517'), 'NSX100-250');
  assert.equal(getAccessoryFrame('LV432598T'), 'NSX400-630');
  assert.equal(getAccessoryFrame('33628'), 'NS630b-1600');
  assert.equal(getAccessoryFrame('UNKNOWN-SKU'), null);
});

test('ATS Automation Registries: breaker groups and mandatory accessory SKUs remain intact', () => {
  assert.ok(ATS_BREAKER_GROUPS.GROUP_1_100_250.includes('BLV429632/29642'));
  assert.ok(ATS_BREAKER_GROUPS.GROUP_2_400_630.includes('BLV432693/32694'));
  assert.ok(ATS_BREAKER_GROUPS.GROUP_3_800_1600.includes('NS800N ML2.0 3P/4P BTS'));

  assert.equal(ATS_ACCESSORIES.LOGIC_PANEL, '29472');
  assert.equal(ATS_ACCESSORIES.PFR, 'RM17TG00');
  assert.equal(ATS_ACCESSORIES.BUSBAR_250, 'LV429358');
  assert.equal(ATS_ACCESSORIES.BUSBAR_400, 'LV432620');
});

test('General Control & 3P Contactor Wiring Registries: wire counts and SKUs match baseline', () => {
  assert.equal(GENERAL_CONTROL_SKUS.FUSE, 'CHD-FUSE-20A-DIN');
  assert.equal(GENERAL_CONTROL_SKUS.WIRING, 'CHD-WIRING-CONTROL');

  assert.equal(GENERAL_CONTROL_WIRING_MAP['A9C20134'], 10);
  assert.equal(GENERAL_CONTROL_WIRING_MAP['RM17TG00'], 6);
  assert.equal(GENERAL_CONTROL_WIRING_MAP['XB5AVM4'], 2);
  assert.equal(GENERAL_CONTROL_WIRING_MAP['PBELKIT4'], 0);

  assert.equal(CONTROL_WIRING_CONTACTORS.length, 13);
  assert.ok(CONTROL_WIRING_CONTACTORS.includes('LC1D25U7'));
  assert.ok(CONTROL_WIRING_CONTACTORS.includes('LC1F225U7'));
});

test('Power Meter Dependencies: mandatory communication/CT module mappings preserved', () => {
  assert.equal(POWER_METER_DEPENDENCIES['TRV00121'], 'LV434201');
  assert.equal(POWER_METER_DEPENDENCIES['LV434128'], 'LV434201');
  assert.equal(POWER_METER_DEPENDENCIES['EM27072DMV53X2SN'], 'TCD3X630150CMX');
  assert.equal(POWER_METER_DEPENDENCIES['48250500'], '48250082');
  assert.equal(POWER_METER_DEPENDENCIES['48250501'], '48250082');
});

test('System Rules Registry: all 11 provenance rule definitions have non-empty metadata', () => {
  const expectedRuleIds = [
    'MCCB_ACCESSORY_SHIELD',
    'MCCB_ACCESSORY_HANDLE',
    'MCCB_TRIP_BASE',
    'ATS_LOGIC_PANEL',
    'ATS_PFR',
    'ATS_BUSBAR',
    'MCB_CHASSIS_LINK',
    'DIGITAL_METER_AUTOMATION',
    'POWER_METER_AUTOMATION',
    'GENERAL_CONTROL_AUTOMATION',
    'CONTROL_WIRING_AUTOMATION',
  ];

  for (const ruleId of expectedRuleIds) {
    const rule = SYSTEM_RULES[ruleId];
    assert.ok(rule, `Missing SYSTEM_RULES entry: ${ruleId}`);
    assert.ok(rule.handler.length > 0, `Empty handler for ${ruleId}`);
    assert.ok(rule.reason.length > 0, `Empty reason for ${ruleId}`);
    assert.ok(rule.quantityExplanation.length > 0, `Empty quantityExplanation for ${ruleId}`);
  }
});
