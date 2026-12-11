'use client';

import { useState, type ChangeEvent } from 'react';
import { Check } from 'lucide-react';
import * as XLSX from 'xlsx';
import { Button } from '@/components/ui/button';
import { mapImportRows, strategiesForImport, suggestMapping, type FieldStrategy, type ImportItem } from '@/lib/excel-import';
import { formatMoney, formatNumber, plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { cell, control, head, panel, textLink } from './styles';

interface PriceChange {
  partNumber: string;
  oldPrice: number | null;
  newPrice: number | null;
  percentChange: number;
  isIncrease: boolean;
  changedFields: string[];
}

interface ComparisonSummary {
  updatedItems: PriceChange[];
  newItems: { missingDescription: boolean }[];
  unchangedCount: number;
  highImpactChanges: (PriceChange & { impactReason: string })[];
  totalUploaded: number;
}

type Step = 'UPLOAD' | 'MAPPING' | 'PREVIEW' | 'SUCCESS';
const steps = [['UPLOAD', 'Upload'], ['MAPPING', 'Map columns'], ['PREVIEW', 'Review']] as const;

const fields = [
  ['partNumber', 'Part number'], ['description', 'Description'], ['unitPrice', 'Unit price'], ['labourHours', 'Labour hours'],
  ['category1', 'Category 1'], ['category2', 'Category 2'], ['category3', 'Category 3'],
] as const;

const defaultStrategies: Record<string, FieldStrategy> = {
  unitPrice: 'ALWAYS_UPDATE', labourHours: 'ALWAYS_UPDATE', description: 'PREFER_EXISTING', subcategory: 'ALWAYS_UPDATE',
};

const chunkSize = 500;

export function ExcelImportView() {
  const [step, setStep] = useState<Step>('UPLOAD');
  const [manualBrand, setManualBrand] = useState('');
  const [file, setFile] = useState<{ name: string; rows: Record<string, unknown>[]; headers: string[] } | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [strategies, setStrategies] = useState(defaultStrategies);
  const [items, setItems] = useState<ImportItem[]>([]);
  const [summary, setSummary] = useState<ComparisonSummary | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setStep('UPLOAD');
    setFile(null);
    setItems([]);
    setSummary(null);
    setError(null);
  };

  const read = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    event.target.value = '';
    if (!chosen) return;
    setBusy('Reading file');
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const workbook = XLSX.read(reader.result, { type: 'binary' });
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[workbook.SheetNames[0]]);
        if (!rows.length) throw new Error('The Excel file appears to be empty.');
        const headers = Object.keys(rows[0]);
        setFile({ name: chosen.name, rows, headers });
        setMapping(suggestMapping(headers));
        setStep('MAPPING');
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : 'The Excel file could not be read.');
      } finally {
        setBusy(null);
      }
    };
    reader.onerror = () => { setError('The Excel file could not be read.'); setBusy(null); };
    reader.readAsBinaryString(chosen);
  };

  const compare = async () => {
    if (!file || !mapping.partNumber) return;
    const mapped = mapImportRows(file.rows, mapping, manualBrand);
    setItems(mapped);
    setSummary(null);
    setError(null);
    if (!mapped.length) {
      setError('No rows have a part number in the chosen column.');
      return;
    }
    setStep('PREVIEW');
    setBusy('Comparing with the catalogue');
    try {
      const response = await fetch('/api/catalog/compare', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: mapped }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'The upload could not be analysed.');
      setSummary(body.summary);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The upload could not be analysed.');
    } finally {
      setBusy(null);
    }
  };

  const runImport = async () => {
    if (!file || !items.length) return;
    setError(null);
    const chunks = Math.ceil(items.length / chunkSize);
    let saved = 0;
    try {
      for (let index = 0; index < chunks; index++) {
        setBusy(`Importing (${Math.round((index / chunks) * 100)}%)`);
        const response = await fetch('/api/catalog', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: items.slice(index * chunkSize, (index + 1) * chunkSize),
            strategies: strategiesForImport(strategies, mapping),
            metadata: { filename: file.name, brand: manualBrand || items[0].brand, totalRows: file.rows.length },
          }),
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.details || body.error || 'A batch failed to upload.');
        }
        saved = Math.min(items.length, (index + 1) * chunkSize);
      }
      setManualBrand('');
      setStep('SUCCESS');
    } catch (failure) {
      const reason = failure instanceof Error ? failure.message : 'The upload failed.';
      setError(saved ? `${reason} The first ${plural(saved, 'row')} were already imported. Check History before running it again.` : `${reason} Nothing was imported.`);
    } finally {
      setBusy(null);
    }
  };

  const current = steps.findIndex(([key]) => key === step);
  const changed = (field: string) => summary?.updatedItems.filter(item => item.changedFields.includes(field)).length ?? 0;

  return (
    <div className="space-y-4">
      <ol aria-label="Import steps" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
        {steps.map(([key, label], index) => {
          const done = step === 'SUCCESS' || index < current;
          return (
            <li key={key} aria-current={step === key ? 'step' : undefined} className={cn('flex items-center gap-2 text-slate-600', step === key && 'font-semibold text-blue-700')}>
              <span aria-hidden="true" className={cn('flex size-5 items-center justify-center rounded-full border border-slate-300 text-[11px] tabular-nums', step === key && 'border-blue-700 bg-blue-700 text-white', done && 'border-blue-200 bg-blue-50 text-blue-700')}>
                {done ? <Check className="size-3" /> : index + 1}
              </span>
              {label}
            </li>
          );
        })}
      </ol>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <p role="status" className={cn('text-sm font-medium text-blue-700', !busy && 'sr-only')}>{busy ? busy + '…' : ''}</p>

      {step === 'UPLOAD' && (
        <section aria-label="Choose a price list" className="max-w-xl space-y-4">
          <label className="grid gap-1 text-sm font-medium text-slate-700">
            Brand (optional)
            <input value={manualBrand} onChange={event => setManualBrand(event.target.value)} placeholder="Schneider Electric" className={cn(control, 'font-normal')} />
            <span className="font-normal text-slate-600">Applies to every imported row, in place of what the file suggests.</span>
          </label>
          <label className="grid gap-1 text-sm font-medium text-slate-700">
            Excel price list (.xlsx or .xls)
            <input type="file" accept=".xlsx,.xls" onChange={read} disabled={Boolean(busy)} className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-sm font-normal text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-blue-600 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-700" />
          </label>
          <p className="text-sm text-slate-600">Partial updates are supported. Nothing is saved until you confirm on the review step.</p>
        </section>
      )}

      {step === 'MAPPING' && file && (
        <section aria-label="Map columns" className="space-y-3">
          <p className="text-sm text-slate-600">
            <span className="font-semibold text-slate-900">{file.name}</span> · {plural(file.rows.length, 'row')}. Choose a column for each field, and how it treats existing values.
          </p>
          <div className={panel}>
            <table className="w-full text-sm max-sm:block">
              <thead className="border-b border-slate-200 text-left max-sm:sr-only">
                <tr>
                  <th scope="col" className={head}>Field</th>
                  <th scope="col" className={head}>Excel column</th>
                  <th scope="col" className={head}>Update mode</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 max-sm:block">
                {fields.map(([id, label]) => (
                  <tr key={id} className="max-sm:block max-sm:py-1">
                    <th scope="row" className={cn(cell, 'text-left align-middle font-medium text-slate-900 max-sm:block max-sm:pb-0')}>
                      {label}{id === 'partNumber' && <span className="font-normal text-slate-600"> (required)</span>}
                    </th>
                    <td className={cn(cell, 'max-sm:block')}>
                      <select aria-label={`Column for ${label}`} value={mapping[id] || ''} onChange={event => setMapping(previous => ({ ...previous, [id]: event.target.value }))} className={cn(control, 'w-full')}>
                        <option value="">Skip field</option>
                        {file.headers.map(header => <option key={header} value={header}>{header}</option>)}
                      </select>
                    </td>
                    <td className={cn(cell, 'align-middle max-sm:block max-sm:pt-0')}>
                      {id === 'partNumber' ? <span className="text-slate-600">Matches products</span>
                        : !mapping[id] ? <span className="text-slate-600">Existing value kept</span>
                          : (
                            <select aria-label={`Update mode for ${label}`} value={strategies[id] || 'ALWAYS_UPDATE'} onChange={event => setStrategies(previous => ({ ...previous, [id]: event.target.value as FieldStrategy }))} className={control}>
                              <option value="ALWAYS_UPDATE">Always update</option>
                              <option value="FILL_MISSING">Fill missing values</option>
                              <option value="PREFER_EXISTING">Prefer existing</option>
                              <option value="IGNORE">Ignore incoming</option>
                            </select>
                          )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <Button variant="ghost" onClick={reset}>Choose another file</Button>
            <Button onClick={compare} disabled={!mapping.partNumber} className="bg-blue-700 hover:bg-blue-800">Compare with catalogue</Button>
          </div>
        </section>
      )}

      {step === 'PREVIEW' && (
        <section aria-label="Review changes" className="space-y-4">
          {summary && (
            <>
              <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                {([['Rows in file', summary.totalUploaded], ['To update', summary.updatedItems.length], ['New', summary.newItems.length], ['Unchanged', summary.unchangedCount]] as const).map(([label, value]) => (
                  <div key={label} className="flex items-baseline gap-1.5">
                    <dt className="text-slate-600">{label}</dt>
                    <dd className="font-semibold text-slate-950 tabular-nums">{formatNumber(value)}</dd>
                  </div>
                ))}
              </dl>

              {summary.highImpactChanges.length > 0 && (
                <div>
                  <h2 className="text-sm font-semibold text-red-800">{plural(summary.highImpactChanges.length, 'high-impact price change')}</h2>
                  <p className="text-sm text-slate-600">These products feed automated calculations or rules, so a price change reaches across the system.</p>
                  <div className={cn(panel, 'mt-2 max-h-72 overflow-y-auto border-red-200')}>
                    <table className="w-full text-sm">
                      <thead className="border-b border-slate-200">
                        <tr>
                          <th scope="col" className={cn(head, 'text-left')}>Part number</th>
                          <th scope="col" className={cn(head, 'text-right')}>Current</th>
                          <th scope="col" className={cn(head, 'text-right')}>New</th>
                          <th scope="col" className={cn(head, 'text-right')}>Change</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {summary.highImpactChanges.map(item => (
                          <tr key={item.partNumber} title={item.impactReason}>
                            <td className={cn(cell, 'font-mono text-xs break-all')}>{item.partNumber}</td>
                            <td className={cn(cell, 'text-right text-slate-600')}>{formatMoney(item.oldPrice ?? 0)}</td>
                            <td className={cn(cell, 'text-right font-semibold')}>{formatMoney(item.newPrice ?? 0)}</td>
                            <td className={cn(cell, 'text-right text-red-700')}>{item.isIncrease ? '+' : '−'}{item.percentChange.toFixed(1)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <details className="text-sm">
                <summary className={cn(textLink, 'cursor-pointer')}>Field change summary</summary>
                <dl className="mt-2 grid max-w-sm grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                  {([
                    ['Prices updated', changed('unitPrice')], ['Labour hours updated', changed('labourHours')],
                    ['Descriptions updated', changed('description')], ['New rows without a description', summary.newItems.filter(item => item.missingDescription).length],
                  ] as const).map(([label, value]) => (
                    <div key={label} className="contents">
                      <dt className="text-slate-600">{label}</dt>
                      <dd className="text-right font-semibold tabular-nums">{formatNumber(value)}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            </>
          )}
          <div className="flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-3">
            <Button variant="ghost" disabled={Boolean(busy)} onClick={() => { setStep('MAPPING'); setError(null); }}>Edit mapping</Button>
            <Button onClick={runImport} disabled={Boolean(busy) || !summary} className="bg-blue-700 hover:bg-blue-800">Import {plural(items.length, 'row')}</Button>
          </div>
        </section>
      )}

      {step === 'SUCCESS' && (
        <section aria-label="Import complete" className="space-y-2 text-sm">
          <h2 className="font-semibold text-slate-950">Import complete</h2>
          <p className="text-slate-600">{file?.name} was applied using your update modes. It is listed under History.</p>
          <Button variant="outline" onClick={reset}>Import another file</Button>
        </section>
      )}
    </div>
  );
}
