'use client';

/**
 * The fixed set of views ChadGPT can show. A response names block types; this registry decides what each one renders,
 * using only the deterministic data carried on the same response. Nothing from the model is rendered as markup.
 */
import React from 'react';
import { AlertTriangle, ArrowUpRight, Check, HelpCircle, Info, OctagonAlert, Plus, Search } from 'lucide-react';
import type {
  AiAssistResponse,
  AiMissingItemSuggestion,
  EstimatingNavigationTarget,
  GroundedCatalogSuggestion,
} from '@/lib/ai-assistant';
import { isProblem, type ResponseBlock, type ResponseBlockType, type ResponseView } from '@/lib/ai-blocks';
import type { AiEngineeringFinding, EngineeringFindingSeverity } from '@/lib/ai-engineering-context';
import { formatCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace';

export interface ResponseActions {
  onNavigate?: (target: EstimatingNavigationTarget) => void;
  onBrowse: (suggestion: AiMissingItemSuggestion) => void;
  onAddProduct: (item: GroundedCatalogSuggestion) => void;
  addedIds?: string[];
  addingId?: string | null;
}

interface BlockProps<T extends ResponseBlockType = ResponseBlockType> {
  block: Extract<ResponseBlock, { type: T }>;
  data: AiAssistResponse;
  view: ResponseView;
  actions: ResponseActions;
}

const SEVERITY: Record<EngineeringFindingSeverity, { heading: string; icon: typeof Check; tone: string }> = {
  conflict: { heading: 'Conflicts', icon: OctagonAlert, tone: 'text-[var(--status-danger-fg)]' },
  warning: { heading: 'To check', icon: AlertTriangle, tone: 'text-[var(--status-warning-fg)]' },
  missing_info: { heading: 'Missing information', icon: HelpCircle, tone: 'text-[var(--status-info-fg)]' },
  info: { heading: 'Rules applied', icon: Info, tone: 'text-muted-foreground' },
  pass: { heading: 'Checks passed', icon: Check, tone: 'text-[var(--status-success-fg)]' },
};
const SEVERITY_ORDER = Object.keys(SEVERITY) as EngineeringFindingSeverity[];

const heading = 'text-base font-semibold leading-snug';
const linkButton = 'h-auto p-0 text-xs has-[>svg]:px-0';

function Disclosure({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceTitle>{label}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="space-y-3">{children}</TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

function FindingGroup({
  severity,
  findings,
  data,
  actions,
}: {
  severity: EngineeringFindingSeverity;
  findings: AiEngineeringFinding[];
  data: AiAssistResponse;
  actions: ResponseActions;
}) {
  const { heading: title, icon: Icon, tone } = SEVERITY[severity];
  return (
    <section className="space-y-2">
      <h3 className={heading}>{title}</h3>
      <ul className="space-y-2.5">
        {findings.map((finding) => {
          const missing = data.missingItems?.find((item) => item.title === finding.title);
          const target = finding.navigation;
          return (
            <li key={finding.id} className="flex gap-2">
              <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${tone}`} />
              <div className="min-w-0 space-y-0.5 wrap-break-word">
                <p className={severity === 'pass' ? undefined : 'font-medium'}>{finding.title}</p>
                {severity !== 'pass' && <p className="text-muted-foreground">{finding.detail}</p>}
                {((target && actions.onNavigate) || missing) && (
                  <p className="flex flex-wrap gap-x-3">
                    {target && actions.onNavigate && (
                      <Button type="button" variant="link" className={linkButton} onClick={() => actions.onNavigate!(target)}>
                        {target.label}
                        <ArrowUpRight />
                      </Button>
                    )}
                    {missing && (
                      <Button type="button" variant="link" className={linkButton} onClick={() => actions.onBrowse(missing)}>
                        Browse catalogue
                        <Search />
                      </Button>
                    )}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Findings({ block, data, view, actions }: BlockProps<'findings'>) {
  const chosen = view.findings.filter((f) => block.findingIds.includes(f.id));
  const groups = (list: AiEngineeringFinding[]) =>
    SEVERITY_ORDER.map((severity) => {
      const found = list.filter((f) => f.severity === severity);
      return found.length ? (
        <FindingGroup key={severity} severity={severity} findings={found} data={data} actions={actions} />
      ) : null;
    });
  const problems = chosen.filter(isProblem);
  const rest = chosen.filter((f) => !isProblem(f));
  if (!problems.length) return <>{groups(rest)}</>;
  return (
    <>
      {groups(problems)}
      {rest.length > 0 && (
        <Disclosure label={`Passed checks and rules (${rest.length})`}>
          {groups(rest)}
        </Disclosure>
      )}
    </>
  );
}

function Metrics({ data }: BlockProps<'metrics'>) {
  const cost = data.costSummary!;
  const metrics = [
    { label: 'Sell, ex GST', value: formatCurrency(cost.sellPriceRounded), note: `${formatCurrency(cost.sellPriceIncGst)} inc GST` },
    { label: 'Effective margin', value: `${(cost.effectiveMarginPct * 100).toFixed(1)}%`, note: cost.priceAdjustment ? `Includes ${formatCurrency(cost.priceAdjustment)} adjustment` : '' },
    { label: 'Material', value: formatCurrency(cost.materialCost), note: cost.sheetmetalUplift > 0 ? `Includes ${formatCurrency(cost.sheetmetalUplift)} uplift` : '' },
    { label: 'Labour', value: formatCurrency(cost.labourCost), note: `${cost.labourHours.toFixed(1)} hours` },
  ];
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-x-4 gap-y-3 tabular-nums">
      {metrics.map((metric) => (
        <div key={metric.label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{metric.label}</dt>
          <dd className="text-2xl font-semibold leading-tight tracking-tight">{metric.value}</dd>
          {metric.note && <dd className="text-xs text-muted-foreground">{metric.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

function CostBreakdown({ data }: BlockProps<'cost_breakdown'>) {
  const { groups, topItems } = data.costBreakdown!;
  const largest = Math.max(...groups.map((g) => g.materialCost), 1);
  return (
    <section className="space-y-2">
      <h3 className={heading}>Material by group</h3>
      <ul className="space-y-2.5">
        {[...groups].sort((a, b) => b.materialCost - a.materialCost).map((group) => (
          <li key={group.key} className="space-y-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 wrap-break-word">{group.label}</span>
              <span className="shrink-0 font-medium tabular-nums">{formatCurrency(group.materialCost)}</span>
            </div>
            <div aria-hidden="true" className="h-1.5 rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-chart-1"
                style={{ width: `${Math.max(0, (group.materialCost / largest) * 100)}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">{group.labourHours.toFixed(1)} labour hours</p>
          </li>
        ))}
      </ul>
      {topItems.length > 0 && (
        <Disclosure label="Largest items">
          {topItems.map((item, index) => (
            <div key={`${item.partNumber}-${index}`} className="flex justify-between gap-3">
              <div className="min-w-0 wrap-break-word">
                <p className="text-foreground">{item.name}</p>
                <p className="text-xs tabular-nums">
                  {[item.partNumber, `Qty ${item.quantity}`].filter(Boolean).join(' · ')}
                </p>
              </div>
              <span className="shrink-0 tabular-nums text-foreground">{formatCurrency(item.cost)}</span>
            </div>
          ))}
        </Disclosure>
      )}
    </section>
  );
}

function ProductComparison({ data, actions }: BlockProps<'product_comparison'>) {
  const note = 'text-xs font-medium text-[var(--status-warning-fg)]';
  return (
    <section className="space-y-2">
      <h3 className={heading}>Catalogue matches</h3>
      <table className="w-full table-fixed border-collapse text-left">
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b border-border">
            <th scope="col" className="pb-1.5 font-medium">Product</th>
            <th scope="col" className="w-24 pb-1.5 pl-2 text-right font-medium">Unit price</th>
            <th scope="col" className="w-10 pb-1.5 pl-2"><span className="sr-only">Add to board</span></th>
          </tr>
        </thead>
        <tbody>
          {data.groundedCatalogSuggestions.map((product) => {
            const added = actions.addedIds?.includes(product.id);
            const adding = actions.addingId === product.id;
            return (
              <tr key={product.id} className="border-b border-border align-top last:border-0">
                <td className="space-y-0.5 py-2.5 wrap-break-word">
                  <p className="font-medium">{product.description}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {[product.partNumber, product.onBoardQuantity ? `${product.onBoardQuantity} on board` : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {product.matchStatus === 'review' && <p role="note" className={note}>Needs review before use</p>}
                  {product.lifecycleWarning && <p role="note" className={note}>{product.lifecycleWarning}</p>}
                  {product.reason && (
                    <details className="text-xs text-muted-foreground">
                      <summary className="cursor-pointer rounded-sm outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
                        {product.matchStatus === 'review' ? 'What to review' : 'Why this match'}
                      </summary>
                      <p className="pt-1">{product.reason}</p>
                    </details>
                  )}
                </td>
                <td className="py-2.5 pl-2 text-right tabular-nums">
                  <p>{formatCurrency(product.unitPrice)}</p>
                  <p className="text-xs text-muted-foreground">{product.labourHours} h labour</p>
                </td>
                <td className="py-2 pl-2 text-right">
                  <Button
                    type="button"
                    size="icon-sm"
                    variant={added ? 'secondary' : 'outline'}
                    disabled={added || adding}
                    aria-label={`${added ? 'Added' : 'Add'} ${product.partNumber}`}
                    onClick={() => actions.onAddProduct(product)}
                  >
                    {adding ? <Spinner /> : added ? <Check /> : <Plus />}
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function Sources({ data }: BlockProps<'sources'>) {
  const evidence = (data.groundedCatalogSuggestions ?? []).filter((p) => p.verifiedSpecs?.length);
  return (
    <Disclosure label="Sources and evidence">
      {data.citations.map((citation) => (
        <div key={citation.referenceCode} className="text-xs">
          <p className="font-medium text-foreground">
            {citation.referenceCode} · {citation.title}
          </p>
          {citation.note && <p>{citation.note}</p>}
        </div>
      ))}
      {evidence.map((product) => (
        <div key={product.id} className="text-xs">
          <p className="font-medium text-foreground">{product.partNumber}: manufacturer data</p>
          <p>{product.verifiedSpecs!.join(' · ')}</p>
        </div>
      ))}
    </Disclosure>
  );
}

const REGISTRY: { [T in ResponseBlockType]: React.ComponentType<BlockProps<T>> } = {
  findings: Findings,
  metrics: Metrics,
  cost_breakdown: CostBreakdown,
  product_comparison: ProductComparison,
  sources: Sources,
};

export default function ResponseBlocks({
  data,
  view,
  actions,
}: {
  data: AiAssistResponse;
  view: ResponseView;
  actions: ResponseActions;
}) {
  return (
    <>
      {view.blocks.map((block) => {
        const Block = REGISTRY[block.type] as React.ComponentType<BlockProps>;
        return (
          <div key={block.type} className="min-w-0 space-y-3 animate-in fade-in duration-200 motion-reduce:animate-none">
            <Block block={block} data={data} view={view} actions={actions} />
          </div>
        );
      })}
    </>
  );
}
