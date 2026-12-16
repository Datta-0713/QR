import { useMemo, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import {
  Banknote,
  BadgeIndianRupee,
  ChartColumn,
  CreditCard,
  Download,
  Percent,
  Receipt,
  RefreshCw,
  Smartphone,
  TrendingDown,
  TrendingUp,
  Trophy,
  Utensils,
  Wallet,
} from 'lucide-react';
import { api, downloadPdf, errorMessage } from '../../lib/api.js';
import {
  cn,
  formatDateLabel,
  formatMoney,
  PERIOD_LABELS,
  PERIOD_OPTIONS,
  todayIsoDate,
} from '../../lib/format.js';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  Input,
  PageHeader,
  PageLoading,
  ProgressBar,
  SectionCard,
  Segmented,
  StatCard,
} from '../../components/ui.jsx';
import { useToast } from '../../components/toast.jsx';

const CHART_COLORS = ['#E64A32', '#F2B544', '#211B18', '#82776D', '#F0A891', '#E6DCCE'];

const PAYMENT_META = [
  { key: 'CASH', label: 'Cash', icon: Banknote, color: '#E64A32' },
  { key: 'UPI', label: 'UPI', icon: Smartphone, color: '#F2B544' },
  { key: 'CARD', label: 'Card', icon: CreditCard, color: '#302721' },
  { key: 'OTHER', label: 'Other', icon: Wallet, color: '#B6AA9C' },
];

function ShareTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2 text-[12.5px] shadow-lift">
      <p className="font-semibold text-ink">{row.name}</p>
      <p className="tabular mt-0.5 text-muted">
        {row.quantitySold} {row.quantitySold === 1 ? 'unit' : 'units'} · {formatMoney(row.salesPaise)}
      </p>
      <p className="tabular mt-0.5 font-semibold text-brand-dark">{row.sharePercent}% of units</p>
    </div>
  );
}

function RankBadge({ rank }) {
  const styles = {
    1: 'bg-amber-soft text-amber-deep ring-[#F2DCB2]',
    2: 'bg-cream text-ink-soft ring-[#E3D7C6]',
    3: 'bg-brand-soft text-brand-dark ring-[#F5D2C8]',
  };
  return (
    <span className={cn('tabular flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[13px] font-bold ring-1 ring-inset', styles[rank] || styles[2])}>
      {rank}
    </span>
  );
}

function SellerRow({ rank, item, lowest = false }) {
  const zero = item.quantitySold <= 0;
  return (
    <li className="flex items-center gap-3 py-3">
      <RankBadge rank={rank} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="truncate text-[13.5px] font-semibold text-ink">{item.name}</p>
          <p className="tabular shrink-0 text-[13px] font-bold text-ink">{formatMoney(item.salesPaise)}</p>
        </div>
        <div className="mt-1 flex items-center gap-2.5">
          <div className="min-w-0 flex-1">
            <ProgressBar value={item.sharePercent} tone={lowest ? (zero ? 'amber' : 'brand') : 'brand'} className="h-1.5" />
          </div>
          <span className={cn('tabular shrink-0 text-[11.5px]', zero ? 'font-semibold text-amber-deep' : 'text-muted')}>
            {zero ? '0 sold' : `${item.quantitySold} ${item.quantitySold === 1 ? 'unit' : 'units'} · ${item.sharePercent}%`}
          </span>
        </div>
      </div>
    </li>
  );
}

export function SalesPage() {
  const { settings } = useOutletContext();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const timeZone = settings?.timezone || 'Asia/Kolkata';
  const today = todayIsoDate(timeZone);

  const period = (searchParams.get('period') || 'TODAY').toUpperCase();
  const from = searchParams.get('from') || '';
  const to = searchParams.get('to') || '';

  const [downloading, setDownloading] = useState(false);

  const updateParams = (patch) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || value === null || value === '' || (key === 'period' && value === 'TODAY')) next.delete(key);
      else next.set(key, value);
    }
    setSearchParams(next, { replace: true });
  };

  const onPeriodChange = (value) => {
    if (value === 'CUSTOM') updateParams({ period: 'CUSTOM', from: from || to || today, to: to || from || today });
    else updateParams({ period: value, from: '', to: '' });
  };

  let customError = '';
  if (period === 'CUSTOM') {
    if (!from || !to) customError = 'Choose both a start date and an end date for the custom range.';
    else if (from > to) customError = 'The start date must be on or before the end date.';
    else if (to > today) customError = 'The custom range cannot end after today’s business date.';
  }
  const queryReady = period !== 'CUSTOM' || !customError;
  const queryString = useMemo(() => {
    const params = new URLSearchParams({ period });
    if (period === 'CUSTOM') {
      params.set('from', from);
      params.set('to', to);
    }
    return params.toString();
  }, [period, from, to]);

  const salesQuery = useQuery({
    queryKey: ['owner', 'sales', period, period === 'CUSTOM' ? from : '', period === 'CUSTOM' ? to : ''],
    queryFn: () => api(`/owner/sales?${queryString}`),
    enabled: queryReady,
  });

  const data = salesQuery.data;
  const totals = data?.totals;
  const items = useMemo(() => data?.items || [], [data]);
  const chartRows = useMemo(() => {
    const sold = items.filter((item) => item.quantitySold > 0).sort((a, b) => b.quantitySold - a.quantitySold || b.salesPaise - a.salesPaise);
    const totalUnits = sold.reduce((sum, item) => sum + item.quantitySold, 0);
    if (!totalUnits) return [];
    const top = sold.slice(0, 5).map((item, index) => ({ ...item, color: CHART_COLORS[index], isOther: false }));
    const rest = sold.slice(5);
    if (rest.length) {
      const quantitySold = rest.reduce((sum, item) => sum + item.quantitySold, 0);
      const salesPaise = rest.reduce((sum, item) => sum + item.salesPaise, 0);
      top.push({
        itemKey: '__other__',
        name: 'Other dishes',
        quantitySold,
        salesPaise,
        sharePercent: Math.round((quantitySold / totalUnits) * 10000) / 100,
        color: CHART_COLORS[5],
        isOther: true,
        dishCount: rest.length,
      });
    }
    return top;
  }, [items]);

  const handleDownload = async () => {
    if (downloading || !queryReady) return;
    setDownloading(true);
    try {
      const name = `food-qr-sales-${period.toLowerCase()}${period === 'CUSTOM' ? `-${from}-to-${to}` : ''}.pdf`;
      await downloadPdf(`/owner/sales/report.pdf?${queryString}`, name);
      toast.success('Sales PDF downloaded for the selected range.');
    } catch (downloadError) {
      toast.error(errorMessage(downloadError));
    } finally {
      setDownloading(false);
    }
  };

  const rangeLabel = data?.from && data?.to ? (data.from === data.to ? formatDateLabel(data.from) : `${formatDateLabel(data.from)} – ${formatDateLabel(data.to)}`) : '';
  const collected = totals?.collectedTotalPaise || 0;
  const paidTickets = totals?.paidOrderCount || 0;
  const averageTicket = paidTickets > 0 ? Math.round(collected / paidTickets) : 0;
  const hasSales = Boolean(totals?.hasSales);

  return (
    <>
      <PageHeader
        eyebrow="Sales & best sellers"
        title="Sales, plainly told"
        description="Collected sales from paid tickets only — in the restaurant’s business dates. One unit-share chart, your Top 3 and Lowest 3 sellers, and a PDF report that matches the active range."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} loading={salesQuery.isFetching && !salesQuery.isLoading} disabled={!queryReady} onClick={() => salesQuery.refetch()}>
              Refresh
            </Button>
            <Button icon={Download} loading={downloading} disabled={!queryReady} onClick={handleDownload}>
              {downloading ? 'Preparing PDF…' : 'Sales PDF'}
            </Button>
          </>
        }
      />

      <Card className="mb-5 p-4 sm:p-5">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0">
            <p className="section-label mb-2">Reporting period</p>
            <div className="no-scrollbar overflow-x-auto pb-0.5">
              <Segmented
                ariaLabel="Sales period"
                value={period}
                onChange={onPeriodChange}
                options={PERIOD_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
              />
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted xl:justify-end">
            {rangeLabel ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-[#FBF6EE] px-3 py-1.5 font-semibold text-ink">
                {rangeLabel}
              </span>
            ) : null}
            <span>Business dates · {timeZone}</span>
          </div>
        </div>

        {period === 'CUSTOM' ? (
          <div className="mt-4 border-t border-line pt-4">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,200px)_minmax(0,200px)_minmax(0,1fr)] sm:items-end">
              <Field label="From" htmlFor="sales-from">
                <Input
                  id="sales-from"
                  type="date"
                  value={from}
                  max={today}
                  invalid={Boolean(customError && (!from || from > to || to > today))}
                  onChange={(event) => updateParams({ from: event.target.value })}
                />
              </Field>
              <Field label="To" htmlFor="sales-to">
                <Input
                  id="sales-to"
                  type="date"
                  value={to}
                  max={today}
                  invalid={Boolean(customError && (!to || from > to || to > today))}
                  onChange={(event) => updateParams({ to: event.target.value })}
                />
              </Field>
              <p className="text-[12px] leading-relaxed text-muted sm:pb-2">
                Both dates are business dates in {timeZone}. Today’s business date is {formatDateLabel(today)}; ranges cannot run into the future.
              </p>
            </div>
            {customError ? (
              <InlineAlert tone="amber" className="mt-3">
                {customError}
              </InlineAlert>
            ) : null}
          </div>
        ) : (
          <p className="mt-3 border-t border-line pt-3 text-[12px] leading-relaxed text-muted">
            {period === 'TODAY' && 'Today’s paid tickets only.'}
            {period === 'WEEKLY' && 'Monday through today — the current week so far.'}
            {period === 'MONTHLY' && 'From the 1st of this month through today.'}
            {period === 'QUARTERLY' && 'From the start of the current calendar quarter through today.'}
            {period === 'HALF_YEARLY' && 'From January or July (current half-year) through today.'}
            {period === 'YEARLY' && 'From 1 January of this year through today.'}
            {period === 'LIFETIME' && 'From the very first recorded sale through today.'}
          </p>
        )}
      </Card>

      {!queryReady ? (
        <Card>
          <EmptyState
            icon={ChartColumn}
            title="Pick a date range"
            description="Choose a start date and an end date above to see sales for a custom period."
          />
        </Card>
      ) : salesQuery.isLoading ? (
        <PageLoading label="Loading sales for the selected period" />
      ) : salesQuery.isError ? (
        <ErrorState title="We could not load the sales report" message={errorMessage(salesQuery.error)} onRetry={() => salesQuery.refetch()} />
      ) : !data ? null : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Collected"
              value={formatMoney(collected)}
              hint={`${paidTickets} paid ${paidTickets === 1 ? 'ticket' : 'tickets'} · ${PERIOD_LABELS[data.period] || data.period}`}
              icon={BadgeIndianRupee}
              tone="brand"
            />
            <StatCard
              label="Paid tickets"
              value={paidTickets}
              hint={paidTickets ? `Average ticket ${formatMoney(averageTicket)}` : 'No tickets settled in this range'}
              icon={Receipt}
              tone="ink"
            />
            <StatCard
              label="Units sold"
              value={totals.totalUnits}
              hint={`${totals.soldDishCount} ${totals.soldDishCount === 1 ? 'dish' : 'dishes'} with sales`}
              icon={Utensils}
              tone="blue"
            />
            <StatCard
              label="Tax collected"
              value={formatMoney(totals.taxCollectedPaise)}
              hint={`${totals.taxCollectedPaise > 0 ? 'Tax on paid tickets' : 'No tax collected in this range'}${totals.discountTotalPaise > 0 ? ` · Discounts ${formatMoney(totals.discountTotalPaise)}` : ''}`}
              icon={Percent}
              tone="amber"
            />
          </div>

          {!hasSales ? (
            <Card className="mt-5">
              <EmptyState
                icon={ChartColumn}
                title="No paid sales in this range"
                description={`No tickets were settled between ${rangeLabel || 'the selected dates'}. Try a wider period, or settle unpaid tickets from the Orders page — only paid tickets count toward sales.`}
              />
            </Card>
          ) : (
            <>
              <div className="mt-5 grid gap-5 xl:grid-cols-[1.18fr_0.82fr]">
                <SectionCard title="Unit share" description={data.notes?.chart || 'Share of total dish units sold in this period.'}>
                  <div className="grid items-center gap-5 lg:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
                    <div className="relative mx-auto h-[236px] w-full max-w-[260px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={chartRows}
                            dataKey="quantitySold"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius="62%"
                            outerRadius="88%"
                            paddingAngle={2}
                            stroke="none"
                            isAnimationActive={false}
                          >
                            {chartRows.map((row) => (
                              <Cell key={row.itemKey} fill={row.color} />
                            ))}
                          </Pie>
                          <Tooltip content={<ShareTooltip />} />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <span className="tabular text-[34px] font-extrabold leading-none tracking-[-0.03em] text-ink">{totals.totalUnits.toLocaleString('en-IN')}</span>
                        <span className="mt-1.5 text-[11.5px] font-semibold uppercase tracking-[0.1em] text-muted">units sold</span>
                      </div>
                    </div>

                    <ul className="min-w-0 space-y-2.5">
                      {chartRows.map((row) => (
                        <li key={row.itemKey} className="flex items-center gap-3">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: row.color }} aria-hidden="true" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-2">
                              <p className="truncate text-[13px] font-semibold text-ink">
                                {row.name}
                                {row.isOther ? <span className="ml-1.5 text-[11px] font-normal text-muted">({row.dishCount} dishes)</span> : null}
                              </p>
                              <p className="tabular shrink-0 text-[12.5px] font-semibold text-ink">{row.sharePercent}%</p>
                            </div>
                            <p className="tabular mt-0.5 text-[11.5px] text-muted">
                              {row.quantitySold} {row.quantitySold === 1 ? 'unit' : 'units'} · {formatMoney(row.salesPaise)}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                </SectionCard>

                <SectionCard title="How guests paid" description="Share of the collected total by payment method.">
                  {(() => {
                    const rows = PAYMENT_META.map((method) => ({
                      ...method,
                      amount: data.paymentBreakdown?.[method.key] || 0,
                      share: collected > 0 ? ((data.paymentBreakdown?.[method.key] || 0) / collected) * 100 : 0,
                    }));
                    return (
                      <ul className="space-y-4">
                        {rows.map((row) => (
                          <li key={row.key}>
                            <div className="flex items-center justify-between gap-3">
                              <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-ink">
                                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-cream text-ink-soft">
                                  <row.icon className="h-4 w-4" aria-hidden="true" />
                                </span>
                                {row.label}
                              </span>
                              <span className="text-right">
                                <span className="tabular block text-[13.5px] font-bold text-ink">{formatMoney(row.amount)}</span>
                                <span className="tabular block text-[11px] text-muted">{collected > 0 ? `${row.share.toFixed(row.share === 0 ? 0 : 1)}%` : '0%'}</span>
                              </span>
                            </div>
                            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EFE6D8]">
                              <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${row.share}%`, backgroundColor: row.color }} />
                            </div>
                          </li>
                        ))}
                      </ul>
                    );
                  })()}
                  <div className="mt-5 grid grid-cols-2 gap-2.5 border-t border-line pt-4">
                    <div className="rounded-2xl bg-cream/70 px-3 py-2.5">
                      <p className="text-[11.5px] font-medium text-muted">Discounts given</p>
                      <p className="tabular mt-1 text-[15px] font-bold text-ink">{formatMoney(totals.discountTotalPaise)}</p>
                    </div>
                    <div className="rounded-2xl bg-amber-soft/60 px-3 py-2.5">
                      <p className="text-[11.5px] font-semibold text-amber-deep">Tax collected</p>
                      <p className="tabular mt-1 text-[15px] font-extrabold text-amber-deep">{formatMoney(totals.taxCollectedPaise)}</p>
                    </div>
                  </div>
                  <p className="mt-3 text-[12px] leading-relaxed text-muted">{data.notes?.collected}</p>
                </SectionCard>
              </div>

              <div className="mt-5 grid gap-5 lg:grid-cols-2">
                <SectionCard
                  title="Top 3 sellers"
                  description="Ranked by units sold in this period."
                  action={
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-brand-dark">
                      <TrendingUp className="h-4 w-4" aria-hidden="true" /> Best performers
                    </span>
                  }
                >
                  {data.topSellers?.length ? (
                    <ol className="divide-y divide-line">
                      {data.topSellers.map((item, index) => (
                        <SellerRow key={item.itemKey} rank={index + 1} item={item} />
                      ))}
                    </ol>
                  ) : (
                    <p className="py-6 text-center text-[13px] text-muted">No dish sales recorded yet in this range.</p>
                  )}
                </SectionCard>

                <SectionCard
                  title="Lowest 3 sellers"
                  description="Slowest movers in this period — zero-sale active dishes included."
                  action={
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-amber-deep">
                      <TrendingDown className="h-4 w-4" aria-hidden="true" /> Watch list
                    </span>
                  }
                >
                  {data.lowestSellers?.length ? (
                    <>
                      <ol className="divide-y divide-line">
                        {data.lowestSellers.map((item, index) => (
                          <SellerRow key={item.itemKey} rank={index + 1} item={item} lowest />
                        ))}
                      </ol>
                      <p className="mt-3 border-t border-line pt-3 text-[12px] leading-relaxed text-muted">{data.notes?.lowest}</p>
                    </>
                  ) : (
                    <p className="py-6 text-center text-[13px] text-muted">Not enough sales data yet in this range.</p>
                  )}
                </SectionCard>
              </div>

              <div className="mt-5 grid gap-5 xl:grid-cols-[0.9fr_1.1fr]">
                <SectionCard title="Daily collected" description="Paid tickets per business day in this range." bodyClassName="pt-2">
                  {data.daily?.length ? (
                    <div className="max-h-[420px] overflow-auto rounded-xl border border-line">
                      <table className="w-full min-w-[520px] border-collapse text-left text-[12.5px]">
                        <thead className="sticky top-0 z-10 bg-[#FBF6EE] text-[11px] font-bold uppercase tracking-[0.07em] text-muted">
                          <tr className="border-b border-line">
                            <th scope="col" className="px-3 py-2.5">Date</th>
                            <th scope="col" className="px-3 py-2.5 text-right">Tickets</th>
                            <th scope="col" className="px-3 py-2.5 text-right">Collected</th>
                            <th scope="col" className="px-3 py-2.5 text-right">UPI</th>
                            <th scope="col" className="px-3 py-2.5 text-right">Cash</th>
                            <th scope="col" className="px-3 py-2.5 text-right">Card</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line bg-surface">
                          {[...data.daily].reverse().map((day) => (
                            <tr key={day.businessDate} className="transition hover:bg-cream/40">
                              <td className="whitespace-nowrap px-3 py-2.5 font-medium text-ink">{formatDateLabel(day.businessDate)}</td>
                              <td className="tabular px-3 py-2.5 text-right text-muted">{day.paidOrderCount}</td>
                              <td className="tabular px-3 py-2.5 text-right font-semibold text-ink">{formatMoney(day.collectedTotalPaise)}</td>
                              <td className="tabular px-3 py-2.5 text-right text-muted">{formatMoney(day.paymentTotals?.UPI || 0)}</td>
                              <td className="tabular px-3 py-2.5 text-right text-muted">{formatMoney(day.paymentTotals?.CASH || 0)}</td>
                              <td className="tabular px-3 py-2.5 text-right text-muted">{formatMoney(day.paymentTotals?.CARD || 0)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="sticky bottom-0 bg-[#FBF6EE]">
                          <tr className="border-t border-line-strong font-semibold text-ink">
                            <td className="px-3 py-2.5 text-[12px] uppercase tracking-wide text-muted">Total</td>
                            <td className="tabular px-3 py-2.5 text-right">{totals.paidOrderCount}</td>
                            <td className="tabular px-3 py-2.5 text-right">{formatMoney(totals.collectedTotalPaise)}</td>
                            <td className="tabular px-3 py-2.5 text-right">{formatMoney(data.paymentBreakdown?.UPI || 0)}</td>
                            <td className="tabular px-3 py-2.5 text-right">{formatMoney(data.paymentBreakdown?.CASH || 0)}</td>
                            <td className="tabular px-3 py-2.5 text-right">{formatMoney(data.paymentBreakdown?.CARD || 0)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  ) : (
                    <p className="py-6 text-center text-[13px] text-muted">No daily summaries in this range.</p>
                  )}
                </SectionCard>

                <SectionCard title="Dish breakdown" description="Every dish sold in this range, plus active dishes with zero sales." bodyClassName="pt-2">
                  <div className="max-h-[420px] overflow-auto rounded-xl border border-line">
                    <table className="w-full min-w-[420px] border-collapse text-left text-[12.5px]">
                      <thead className="sticky top-0 z-10 bg-[#FBF6EE] text-[11px] font-bold uppercase tracking-[0.07em] text-muted">
                        <tr className="border-b border-line">
                          <th scope="col" className="px-3 py-2.5">Dish</th>
                          <th scope="col" className="px-3 py-2.5 text-right">Units</th>
                          <th scope="col" className="px-3 py-2.5 text-right">Share</th>
                          <th scope="col" className="px-3 py-2.5 text-right">Sales</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line bg-surface">
                        {items.map((item) => (
                          <tr key={item.itemKey} className="transition hover:bg-cream/40">
                            <td className="px-3 py-2.5">
                              <span className="font-medium text-ink">{item.name}</span>
                              {item.zeroSales ? (
                                <span className="ml-2">
                                  <Badge tone="amber">No sales</Badge>
                                </span>
                              ) : null}
                            </td>
                            <td className="tabular px-3 py-2.5 text-right text-ink">{item.quantitySold}</td>
                            <td className="tabular px-3 py-2.5 text-right text-muted">{item.sharePercent}%</td>
                            <td className="tabular px-3 py-2.5 text-right font-semibold text-ink">{formatMoney(item.salesPaise)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </SectionCard>
              </div>

              <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-line bg-[#FBF6EE] px-4 py-3.5 text-[12px] leading-relaxed text-muted">
                <Trophy className="mt-0.5 h-4 w-4 shrink-0 text-amber-deep" aria-hidden="true" />
                <p>
                  <span className="font-semibold text-ink">How this report is built:</span> {data.notes?.collected} {data.notes?.lowest} The sales PDF exports exactly this range, totals, rankings and unit share.
                </p>
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
