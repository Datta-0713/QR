import { Link, useOutletContext, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BadgeIndianRupee,
  ChartColumn,
  ChefHat,
  CircleCheck,
  ClipboardList,
  Clock,
  ConciergeBell,
  CookingPot,
  Plus,
  Receipt,
  TriangleAlert,
  Utensils,
} from 'lucide-react';
import { api, errorMessage } from '../../lib/api.js';
import { formatDateLabel, formatMoney, formatQuantity, formatTime } from '../../lib/format.js';
import { Badge, Button, EmptyState, ErrorState, PageHeader, PageLoading, ProgressBar, SectionCard, StatCard } from '../../components/ui.jsx';
import { KitchenStatusBadge } from '../../components/domain.jsx';

const PIPELINE = [
  { key: 'NEW', label: 'New', hint: 'Waiting for kitchen', tone: 'amber', icon: ClipboardList },
  { key: 'PREPARING', label: 'Preparing', hint: 'On the stove', tone: 'blue', icon: ChefHat },
  { key: 'READY', label: 'Ready', hint: 'For the floor', tone: 'success', icon: ConciergeBell },
  { key: 'SERVED', label: 'Served', hint: 'At the table', tone: 'neutral', icon: CircleCheck },
  { key: 'CANCELLED', label: 'Cancelled', hint: 'Nothing active', tone: 'neutral', icon: TriangleAlert },
];

export function OverviewPage() {
  const navigate = useNavigate();
  const { owner, settings } = useOutletContext();
  const overviewQuery = useQuery({ queryKey: ['owner', 'overview'], queryFn: () => api('/owner/overview') });

  if (overviewQuery.isLoading) {
    return (
      <>
        <PageHeader eyebrow="Overview" title="Today at a glance" description="Loading today’s tickets and prepared-dish board…" />
        <PageLoading />
      </>
    );
  }

  if (overviewQuery.isError) {
    return (
      <>
        <PageHeader eyebrow="Overview" title="Today at a glance" description="Your live service summary for today." />
        <ErrorState title="We could not load today’s overview" message={errorMessage(overviewQuery.error)} onRetry={() => overviewQuery.refetch()} />
      </>
    );
  }

  const data = overviewQuery.data;
  const { sales, kitchenCounts, tables, unpaidOrders, preparation } = data;
  const activeKitchen = (kitchenCounts.NEW || 0) + (kitchenCounts.PREPARING || 0) + (kitchenCounts.READY || 0);
  const settledShare = sales.orderCount ? Math.round((sales.paidOrderCount / sales.orderCount) * 100) : 0;
  const restaurantName = settings?.name || 'your restaurant';

  return (
    <>
      <PageHeader
        eyebrow="Overview"
        title="Today at a glance"
        description={`${owner?.name?.split(' ')[0] || 'Welcome'}, here is how ${restaurantName} is running on ${formatDateLabel(data.businessDate)}.`}
        actions={
          <>
            <Button variant="secondary" icon={ChartColumn} onClick={() => navigate('/owner/sales')}>
              Sales & best sellers
            </Button>
            <Button icon={Plus} onClick={() => navigate('/owner/orders?new=1')}>
              New order
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Collected today"
          value={formatMoney(sales.collectedTotalPaise)}
          hint={`From ${sales.paidOrderCount} paid ${sales.paidOrderCount === 1 ? 'ticket' : 'tickets'}`}
          icon={BadgeIndianRupee}
          tone="success"
        />
        <StatCard
          label="Outstanding"
          value={formatMoney(sales.outstandingTotalPaise)}
          hint={`${sales.unpaidOrderCount} unpaid ${sales.unpaidOrderCount === 1 ? 'ticket' : 'tickets'} still open`}
          icon={Receipt}
          tone="amber"
        />
        <StatCard
          label="Paid tickets"
          value={sales.paidOrderCount}
          hint={`${settledShare}% of today’s ${sales.orderCount} tickets`}
          icon={CircleCheck}
          tone="ink"
        />
        <StatCard
          label="In the kitchen"
          value={activeKitchen}
          hint={`${kitchenCounts.NEW || 0} new · ${kitchenCounts.PREPARING || 0} preparing · ${kitchenCounts.READY || 0} ready`}
          icon={ChefHat}
          tone={activeKitchen > 0 ? 'blue' : 'ink'}
        />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <SectionCard
          title="Kitchen pipeline"
          description="Kitchen state is tracked per line and separate from payment. Counts below are today’s tickets."
          action={
            <Link to="/owner/orders" className="inline-flex items-center gap-1 text-[13px] font-semibold text-brand-dark hover:underline">
              Open orders <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          }
        >
          <div className="grid gap-2.5 sm:grid-cols-5">
            {PIPELINE.map((stage) => {
              const count = kitchenCounts[stage.key] || 0;
              const tones = {
                amber: 'bg-amber-soft text-amber-deep',
                blue: 'bg-info-soft text-info',
                success: 'bg-success-soft text-success-dark',
                neutral: 'bg-cream text-ink-soft',
              };
              return (
                <button
                  key={stage.key}
                  type="button"
                  onClick={() => navigate(`/owner/orders?status=${stage.key}`)}
                  className="group flex flex-col items-start rounded-2xl border border-line bg-[#FBF6EE] p-3.5 text-left transition hover:border-line-strong hover:bg-surface hover:shadow-card"
                >
                  <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${tones[stage.tone]}`}>
                    <stage.icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="tabular mt-3 text-[26px] font-extrabold leading-none tracking-[-0.03em] text-ink">{count}</span>
                  <span className="mt-1.5 text-[13px] font-semibold text-ink">{stage.label}</span>
                  <span className="mt-0.5 text-[11.5px] leading-snug text-muted">{stage.hint}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-5">
            <div className="mb-1.5 flex items-center justify-between text-[12px] text-muted">
              <span>Payment progress today</span>
              <span className="tabular font-semibold text-ink">
                {formatMoney(sales.collectedTotalPaise)} of {formatMoney(sales.collectedTotalPaise + sales.outstandingTotalPaise)}
              </span>
            </div>
            <ProgressBar
              value={
                sales.collectedTotalPaise + sales.outstandingTotalPaise > 0
                  ? (sales.collectedTotalPaise / (sales.collectedTotalPaise + sales.outstandingTotalPaise)) * 100
                  : 0
              }
            />
            <p className="mt-2 text-[12px] leading-relaxed text-muted">
              Paid tickets stay visible on the floor with a calm green marker. Unpaid tickets are settled only when you explicitly select them in Orders.
            </p>
          </div>
        </SectionCard>

        <SectionCard
          title="Prepared dishes"
          description="Today’s board and anything close to running out."
          action={
            <Link to="/owner/preparation" className="inline-flex items-center gap-1 text-[13px] font-semibold text-brand-dark hover:underline">
              Manage <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          }
        >
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl bg-cream/70 px-3 py-3">
              <p className="text-[11.5px] font-semibold text-muted">Active dishes</p>
              <p className="tabular mt-1 text-[22px] font-extrabold leading-none text-ink">{preparation.totalActiveDishes}</p>
            </div>
            <div className="rounded-2xl bg-amber-soft/70 px-3 py-3">
              <p className="text-[11.5px] font-semibold text-amber-deep">Low stock</p>
              <p className="tabular mt-1 text-[22px] font-extrabold leading-none text-amber-deep">{preparation.lowStockCount}</p>
            </div>
            <div className="rounded-2xl bg-danger-soft/70 px-3 py-3">
              <p className="text-[11.5px] font-semibold text-danger">Sold out</p>
              <p className="tabular mt-1 text-[22px] font-extrabold leading-none text-danger">{preparation.soldOutCount}</p>
            </div>
          </div>

          <div className="mt-4">
            {preparation.lowStock?.length ? (
              <ul className="divide-y divide-line">
                {preparation.lowStock.map((item) => (
                  <li key={item.menuItemId} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="flex min-w-0 items-center gap-2 text-[13.5px] font-medium text-ink">
                      <Utensils className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                      <span className="truncate">{item.name}</span>
                    </span>
                    <Badge tone="amber">{formatQuantity(item.remainingQuantity, item.stockUnit)} left</Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex items-center gap-2.5 rounded-2xl border border-dashed border-line-strong px-3.5 py-3 text-[13px] text-muted">
                <CookingPot className="h-4 w-4 shrink-0" aria-hidden="true" />
                Nothing is running low right now.
              </div>
            )}
          </div>
        </SectionCard>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <SectionCard
          title="Table board"
          description="Tables that have tickets today, with paid and unpaid totals."
          bodyClassName="pt-1"
        >
          {tables.length === 0 ? (
            <EmptyState
              icon={Utensils}
              title="No tickets yet today"
              description="When a guest scans a table QR or your team punches in an order, the table will appear here."
              action={
                <Button size="sm" icon={Plus} onClick={() => navigate('/owner/orders?new=1')}>
                  Create a reception order
                </Button>
              }
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {tables.map((table) => {
                const allPaid = table.unpaidCount === 0 && table.paidCount > 0;
                return (
                  <button
                    key={table.tableId}
                    type="button"
                    onClick={() => navigate(`/owner/orders?table=${table.tableId}`)}
                    className={`group relative overflow-hidden rounded-2xl border p-4 text-left transition hover:shadow-card ${
                      allPaid ? 'border-[#C7DFD0] bg-success-soft/60' : table.unpaidCount > 0 ? 'border-line bg-surface' : 'border-line bg-surface'
                    }`}
                  >
                    <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${allPaid ? 'bg-success' : table.unpaidCount > 0 ? 'bg-amber' : 'bg-line-strong'}`} />
                    <div className="flex items-start justify-between gap-2 pl-1.5">
                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-bold tracking-[-0.01em] text-ink">{table.tableLabel}</p>
                        <p className="mt-0.5 text-[12px] text-muted">
                          {table.ticketCount} {table.ticketCount === 1 ? 'ticket' : 'tickets'}
                        </p>
                      </div>
                      {allPaid ? <Badge tone="success">All paid</Badge> : <Badge tone="amber">{table.unpaidCount} unpaid</Badge>}
                    </div>
                    <div className="mt-3 flex items-end justify-between gap-2 pl-1.5">
                      <div>
                        <p className="text-[11px] font-medium text-muted">Outstanding</p>
                        <p className={`tabular text-[16px] font-bold ${table.unpaidTotalPaise > 0 ? 'text-amber-deep' : 'text-success-dark'}`}>
                          {formatMoney(table.unpaidTotalPaise)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] font-medium text-muted">Paid</p>
                        <p className="tabular text-[13px] font-semibold text-success-dark">{formatMoney(table.paidTotalPaise)}</p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Unpaid tickets"
          description="Newest open tickets across all tables."
          action={
            unpaidOrders.length ? (
              <Link to="/owner/orders" className="inline-flex items-center gap-1 text-[13px] font-semibold text-brand-dark hover:underline">
                Settle <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : null
          }
        >
          {unpaidOrders.length === 0 ? (
            <EmptyState icon={CircleCheck} title="Everything is settled" description="There are no unpaid tickets for today." className="py-8" />
          ) : (
            <ul className="divide-y divide-line">
              {[...unpaidOrders]
                .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
                .slice(0, 6)
                .map((order) => (
                  <li key={order.id}>
                    <button
                      type="button"
                      onClick={() => navigate(`/owner/orders?table=${order.tableId}`)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-1.5 py-3 text-left transition hover:bg-cream/50"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[13.5px] font-semibold text-ink">{order.tableLabel}</span>
                          <span className="tabular text-[11.5px] text-muted">{order.orderNumber}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <KitchenStatusBadge status={order.kitchenStatus} />
                          <span className="inline-flex items-center gap-1 text-[11.5px] text-muted">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {formatTime(order.createdAt)}
                          </span>
                        </div>
                      </div>
                      <span className="tabular shrink-0 text-[14px] font-bold text-amber-deep">{formatMoney(order.totalPaise)}</span>
                    </button>
                  </li>
                ))}
            </ul>
          )}
          {unpaidOrders.length > 6 ? <p className="mt-2 text-[12px] text-muted">+{unpaidOrders.length - 6} more open tickets in Orders.</p> : null}
        </SectionCard>
      </div>
    </>
  );
}
