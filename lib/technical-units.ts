/** ETIM unit codes seen in live Schneider responses, with the unit name the supplier declared for each. */
const unitSymbols: Readonly<Record<string, string>> = {
  EU570459: 'A', EU570170: 'kA', EU570079: 'V', EU570448: 'mm', EU570028: 'Hz', EU570073: '°C', EU570193: 'kV', EU570020: 'N',
};

/** A unit symbol from an ETIM unit code. Symbols and unknown codes pass through unchanged. */
export const unitSymbol = (unit: string | null): string | null => (unit ? unitSymbols[unit] ?? unit : null);

export type FeatureValue =
  | { kind: 'number'; value: number }
  | { kind: 'range'; min: number; max: number }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'choice'; code: string; label: string | null }
  | { kind: 'text'; text: string }
  | { kind: 'not-applicable' };

const numeric = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  return typeof value === 'string' && /^\s*-?\d+(?:\.\d+)?\s*$/.test(value) ? Number(value) : null;
};

/** Interprets a stored feature value. "-" and empty values are not applicable, never zero. */
export function parseFeatureValue(feature: { values: readonly (string | number | boolean)[]; valueNames?: readonly string[]; code?: string; name?: string | null; unit?: string | null }): FeatureValue {
  const values = feature.values.filter(value => !(typeof value === 'string' && ['', '-'].includes(value.trim())));
  if (!values.length) return { kind: 'not-applicable' };
  if (values.length === 2) {
    const [min, max] = values.map(numeric);
    if (min !== null && max !== null) return { kind: 'range', min, max };
  }
  const [first] = values;
  if (typeof first === 'boolean') return { kind: 'boolean', value: first };
  if (typeof first === 'string' && /^(true|false)$/i.test(first.trim())) return { kind: 'boolean', value: first.trim().toLowerCase() === 'true' };
  const number = numeric(first);
  if (number !== null) return { kind: 'number', value: number };
  if (typeof first === 'string' && /^EV\d{6}$/.test(first)) return { kind: 'choice', code: first, label: feature.valueNames?.[0] ?? null };
  return { kind: 'text', text: String(first) };
}

export function displayFeatureValue(value: FeatureValue, unit: string | null): string {
  const suffix = unit ? ' ' + unit : '';
  switch (value.kind) {
    case 'number': return value.value + suffix;
    case 'range': return `${value.min}–${value.max}${suffix}`;
    case 'boolean': return value.value ? 'Yes' : 'No';
    case 'choice': return value.label ?? value.code;
    case 'text': return value.text;
    default: return 'Not applicable';
  }
}

