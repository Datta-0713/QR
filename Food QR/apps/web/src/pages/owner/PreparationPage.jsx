import { useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CircleAlert,
  CircleCheck,
  CircleX,
  Clock,
  CookingPot,
  Pencil,
  RefreshCw,
  Search,
  TriangleAlert,
  UtensilsCrossed,
} from 'lucide-react';
import { api, errorMessage } from '../../lib/api.js';
import { cn, formatDateLabel, formatDateTime, formatMoney, formatQuantity } from '../../lib/format.js';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  Input,
  Modal,
  PageHeader,
  PageLoading,
  SearchInput,
  Segmented,
  StatCard,
  Switch,
  Textarea,
} from '../../components/ui.jsx';
import { useToast } from '../../components/toast.jsx';

function isVariantLow(variant) {
  return Boolean(variant.active && variant.available && variant.availableQuantity !== null && variant.availableQuantity > 0 && variant.availableQuantity <= 3);
}

function isItemLow(item) {
  return !item.manualOutOfStock && item.variants.some(isVariantLow);
}

function isItemOut(item) {
  return Boolean(item.manualOutOfStock || !item.dishAvailable);
}

function ItemStatusBadge({ item }) {
  if (item.manualOutOfStock) return <Badge tone="danger" dot>Out of stock</Badge>;
  if (!item.dishAvailable) return <Badge tone="danger" dot>Sold out</Badge>;
  if (isItemLow(item)) return <Badge tone="amber" dot>Low stock</Badge>;
  return <Badge tone="success" dot>Available</Badge>;
}

function StockBar({ prepared, reserved, remaining }) {
  const total = Math.max(prepared, reserved + remaining, 1);
  const reservedPct = Math.min(100, (reserved / total) * 100);
  const remainingPct = Math.min(100 - reservedPct, (Math.max(0, remaining) / total) * 100);
  return (
    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#EFE6D8]" aria-hidden="true">
      <div className="h-full bg-brand transition-[width] duration-500" style={{ width: `${reservedPct}%` }} />
      <div className="h-full bg-amber transition-[width] duration-500" style={{ width: `${remainingPct}%` }} />
    </div>
  );
}

function variantAvailabilityText(variant, item) {
  if (variant.active === false) return { text: 'Portion inactive', tone: 'muted' };
  if (item.manualOutOfStock) return { text: 'Paused', tone: 'muted' };
  if (variant.availableQuantity === null) return { text: 'Not stock-tracked', tone: 'neutral' };
  if (!variant.available) return { text: 'None left', tone: 'danger' };
  if (variant.availableQuantity <= 3) return { text: `${variant.availableQuantity} ${variant.availableQuantity === 1 ? 'portion' : 'portions'} left`, tone: 'amber' };
  return { text: `${variant.availableQuantity} portions left`, tone: 'neutral' };
}

/* -------------------------------------------------------------------------- */
/*  Adjust dialog                                                              */
/* -------------------------------------------------------------------------- */

function AdjustDialog({ open, onClose, item, presetOutOfStock = false }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [prepared, setPrepared] = useState('0');
  const [outOfStock, setOutOfStock] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !item) return;
    setPrepared(String(item.preparedQuantity));
    setOutOfStock(presetOutOfStock ? true : Boolean(item.manualOutOfStock));
    setReason(item.outOfStockReason || '');
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item]);

  if (!item) return null;

  const unit = item.stockUnit;
  const reserved = item.reservedQuantity;
  const standard = item.standardDailyPreparedQuantity;
  const trimmed = prepared.trim();
  const numeric = /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
  const quantityValid = Number.isInteger(numeric) && numeric >= 0;
  const belowReserved = quantityValid && numeric < reserved;
  const quantityError = !quantityValid ? 'Enter a whole number of base units.' : belowReserved ? `${reserved} ${unit} is already reserved by accepted orders. Today’s prepared quantity cannot be lower.` : '';
  const previewRemaining = quantityValid && !belowReserved ? numeric - reserved : Math.max(0, item.remainingQuantity);
  const canSubmit = quantityValid && !belowReserved && !submitting;

  const onSubmit = async (event) => {
    event.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    try {
      const payload = {
        preparedQuantity: numeric,
        manualOutOfStock: outOfStock,
        ...(outOfStock || reason.trim() ? { reason: reason.trim() } : {}),
      };
      const result = await api(`/owner/daily-preparation/${item.menuItemId}`, { method: 'PATCH', body: payload });
      await queryClient.invalidateQueries({ queryKey: ['owner'] });
      if (result.changed) toast.success(`Today’s preparation updated for ${item.name}.`);
      else toast.info('Nothing changed — today’s board already matches those values.');
      onClose();
    } catch (submitError) {
      if (submitError?.code === 'PREPARED_BELOW_RESERVED') {
        setError(`${reserved} ${unit} is already reserved. Set prepared quantity to at least ${reserved} ${unit}.`);
        queryClient.invalidateQueries({ queryKey: ['owner'] });
      } else {
        setError(errorMessage(submitError));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={submitting ? () => {} : onClose}
      size="md"
      title={`Adjust today · ${item.name}`}
      description="This override applies to today’s business date only. The standard quantity returns automatically on the next business day."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="prep-form" loading={submitting} disabled={!canSubmit}>
            Save today’s prep
          </Button>
        </>
      }
    >
      <form id="prep-form" onSubmit={onSubmit} noValidate className="space-y-5">
        {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[
            { label: 'Standard', value: formatQuantity(standard, unit), tone: 'text-ink' },
            { label: 'Prepared now', value: formatQuantity(item.preparedQuantity, unit), tone: 'text-ink' },
            { label: 'Reserved', value: formatQuantity(reserved, unit), tone: 'text-brand-dark' },
            { label: 'Remaining', value: formatQuantity(item.remainingQuantity, unit), tone: item.remainingQuantity <= 0 ? 'text-danger' : 'text-amber-deep' },
          ].map((cell) => (
            <div key={cell.label} className="rounded-2xl border border-line bg-[#FBF6EE] px-3 py-3">
              <p className="text-[11px] font-medium text-muted">{cell.label}</p>
              <p className={cn('tabular mt-1 text-[14px] font-bold leading-tight', cell.tone)}>{cell.value}</p>
            </div>
          ))}
        </div>

        <Field
          label={`Prepared quantity today (${unit})`}
          htmlFor="prep-quantity"
          required
          error={quantityValid && prepared !== '' ? quantityError : undefined}
          hint={
            reserved > 0
              ? `At least ${formatQuantity(reserved, unit)} is reserved by accepted orders and cannot be reduced here.`
              : `The kitchen’s standard default for this dish is ${formatQuantity(standard, unit)}.`
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id="prep-quantity"
              data-autofocus
              type="number"
              min={reserved}
              step={1}
              inputMode="numeric"
              value={prepared}
              invalid={Boolean(quantityValid && prepared !== '' && quantityError) || trimmed === '' || !quantityValid}
              onChange={(event) => {
                setPrepared(event.target.value);
                setError('');
              }}
              className="w-36"
            />
            <span className="rounded-full bg-cream px-2.5 py-1 text-[12px] font-semibold text-ink-soft">{unit}</span>
            {numeric !== standard ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setPrepared(String(standard))}
                disabled={standard < reserved}
                title={standard < reserved ? 'Standard is lower than what is already reserved.' : 'Reset to the standard daily quantity'}
              >
                Use standard ({formatQuantity(standard, unit)})
              </Button>
            ) : null}
          </div>
        </Field>

        <div className="rounded-2xl border border-line bg-[#FBF6EE] p-4">
          <StockBar prepared={quantityValid && !belowReserved ? numeric : item.preparedQuantity} reserved={reserved} remaining={previewRemaining} />
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-brand" aria-hidden="true" /> Reserved {formatQuantity(reserved, unit)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber" aria-hidden="true" /> Left for new orders {formatQuantity(previewRemaining, unit)}
            </span>
          </div>
          {belowReserved ? (
            <p className="mt-2 text-[12.5px] font-medium text-danger" role="alert">
              {reserved} {unit} is already committed to accepted tickets. Raise the prepared quantity to at least {reserved} {unit} to save.
            </p>
          ) : null}
        </div>

        <div className="border-t border-line pt-4">
          <Switch
            checked={outOfStock}
            onChange={(value) => {
              setOutOfStock(value);
              setError('');
            }}
            label="Stop taking orders for this dish today"
            description="Hides this dish on the guest QR menu and waiter ordering until switched back on. Today’s prepared and reserved numbers stay as they are."
          />
          {outOfStock ? (
            <Field label="Reason shown to staff (optional)" htmlFor="prep-reason" className="mt-3.5" hint="Helps the floor explain why the dish is unavailable.">
              <Textarea
                id="prep-reason"
                rows={2}
                maxLength={240}
                placeholder="e.g. Paneer ran out before the dinner rush"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*  Dish prep card                                                             */
/* -------------------------------------------------------------------------- */

function PrepCard({ item, busy, onAdjust, onQuickToggle }) {
  const unit = item.stockUnit;
  const out = isItemOut(item);
  const low = isItemLow(item);
  const prepared = item.preparedQuantity;
  const reserved = item.reservedQuantity;
  const remaining = item.remainingQuantity;
  const adjustedByName = item.adjustedBy?.name || '';

  return (
    <article className={cn('card flex flex-col p-4 sm:p-5', item.manualOutOfStock && 'border-[#EFCFCB] bg-[#FDF9F8]')}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            className={cn(
              'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
              item.manualOutOfStock ? 'bg-danger-soft text-danger' : out ? 'bg-cream text-muted' : low ? 'bg-amber-soft text-amber-deep' : 'bg-success-soft text-success-dark',
            )}
          >
            <CookingPot className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold leading-snug tracking-[-0.01em] text-ink">{item.name}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <Badge tone="neutral">Base unit: {unit}</Badge>
              {item.isOverridden ? <Badge tone="amber">Today’s override</Badge> : null}
            </div>
          </div>
        </div>
        <ItemStatusBadge item={item} />
      </div>

      {item.manualOutOfStock ? (
        <div className="mt-3.5 flex items-start gap-2 rounded-xl border border-[#EFCFCB] bg-danger-soft/70 px-3 py-2.5 text-[12.5px] leading-relaxed text-danger">
          <CircleX className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-semibold">Orders are paused for this dish.</p>
            {item.outOfStockReason ? <p className="mt-0.5">“{item.outOfStockReason}”</p> : null}
          </div>
        </div>
      ) : null}

      <div className="mt-4 grid grid-cols-3 gap-2">
        <div className="rounded-2xl border border-line bg-[#FBF6EE] px-3 py-2.5">
          <p className="text-[11px] font-medium text-muted">Prepared</p>
          <p className="tabular mt-1 text-[17px] font-bold leading-none text-ink">
            {formatQuantity(prepared, unit)}
          </p>
          <p className="mt-1 text-[10.5px] text-muted">Standard {formatQuantity(item.standardDailyPreparedQuantity, unit)}</p>
        </div>
        <div className="rounded-2xl border border-[#F5D2C8] bg-brand-soft/60 px-3 py-2.5">
          <p className="text-[11px] font-medium text-brand-dark">Reserved</p>
          <p className="tabular mt-1 text-[17px] font-bold leading-none text-brand-dark">{formatQuantity(reserved, unit)}</p>
          <p className="mt-1 text-[10.5px] text-brand-dark/70">By accepted orders</p>
        </div>
        <div className={cn('rounded-2xl border px-3 py-2.5', remaining <= 0 ? 'border-[#EFCFCB] bg-danger-soft/60' : 'border-[#F0D8AE] bg-amber-soft/70')}>
          <p className={cn('text-[11px] font-semibold', remaining <= 0 ? 'text-danger' : 'text-amber-deep')}>Remaining</p>
          <p className={cn('tabular mt-1 text-[20px] font-extrabold leading-none tracking-[-0.02em]', remaining <= 0 ? 'text-danger' : 'text-amber-deep')}>{formatQuantity(remaining, unit)}</p>
          <p className={cn('mt-1 text-[10.5px]', remaining <= 0 ? 'text-danger/75' : 'text-amber-deep/80')}>{remaining <= 0 ? 'Nothing left' : 'For new orders'}</p>
        </div>
      </div>

      <div className="mt-3">
        <StockBar prepared={prepared} reserved={reserved} remaining={remaining} />
      </div>

      <ul className="mt-4 flex-1 space-y-1.5 border-t border-line/80 pt-3.5">
        {item.variants.map((variant) => {
          const availability = variantAvailabilityText(variant, item);
          return (
            <li key={variant.id} className={cn('flex items-center justify-between gap-3 text-[12.5px]', variant.active === false && 'opacity-55')}>
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate font-semibold text-ink">{variant.name}</span>
                <span className="shrink-0 text-muted">
                  {variant.consumptionAmount > 0 ? `uses ${formatQuantity(variant.consumptionAmount, unit)}` : 'not tracked'}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="tabular hidden text-[12px] text-muted sm:inline">{formatMoney(variant.pricePaise)}</span>
                <Badge
                  tone={availability.tone === 'danger' ? 'danger' : availability.tone === 'amber' ? 'amber' : availability.tone === 'muted' ? 'neutral' : 'neutral'}
                  className={cn(availability.tone === 'muted' && 'opacity-70')}
                >
                  {availability.text}
                </Badge>
              </span>
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line/80 pt-3.5">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted">
          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {item.adjustedAt ? `${adjustedByName ? `${adjustedByName} · ` : ''}${formatDateTime(item.adjustedAt)}` : 'Standard quantity — not touched today'}
          </span>
        </span>
        <div className="flex items-center gap-2">
          {item.manualOutOfStock ? (
            <Button size="sm" variant="secondary" icon={CircleCheck} loading={busy} onClick={() => onQuickToggle(item, false)}>
              Resume orders
            </Button>
          ) : (
            <Button size="sm" variant="danger-soft" icon={CircleX} loading={busy} onClick={() => onQuickToggle(item, true)}>
              Mark out
            </Button>
          )}
          <Button size="sm" variant="secondary" icon={Pencil} onClick={() => onAdjust(item)}>
            Adjust
          </Button>
        </div>
      </div>
    </article>
  );
}

/* -------------------------------------------------------------------------- */
/*  Page                                                                       */
/* -------------------------------------------------------------------------- */

export function PreparationPage() {
  const { settings } = useOutletContext();
  const toast = useToast();
  const queryClient = useQueryClient();
  const prepQuery = useQuery({ queryKey: ['owner', 'daily-preparation'], queryFn: () => api('/owner/daily-preparation') });
  const items = useMemo(() => prepQuery.data?.items || [], [prepQuery.data]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [adjust, setAdjust] = useState({ open: false, item: null, presetOutOfStock: false });
  const [busyId, setBusyId] = useState(null);

  const counts = useMemo(
    () => ({
      all: items.length,
      available: items.filter((item) => !isItemOut(item) && !isItemLow(item)).length,
      low: items.filter((item) => !isItemOut(item) && isItemLow(item)).length,
      out: items.filter(isItemOut).length,
      lowOrOut: items.filter((item) => isItemOut(item) || isItemLow(item)).length,
    }),
    [items],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter === 'AVAILABLE' && (isItemOut(item) || isItemLow(item))) return false;
      if (statusFilter === 'LOW' && !(isItemLow(item) && !isItemOut(item))) return false;
      if (statusFilter === 'OUT' && !isItemOut(item)) return false;
      if (!term) return true;
      return `${item.name} ${item.variants.map((variant) => variant.name).join(' ')}`.toLowerCase().includes(term);
    });
  }, [items, search, statusFilter]);

  const quickToggle = async (item, outOfStock) => {
    setBusyId(item.menuItemId);
    try {
      await api(`/owner/daily-preparation/${item.menuItemId}`, { method: 'PATCH', body: { manualOutOfStock: outOfStock } });
      await queryClient.invalidateQueries({ queryKey: ['owner'] });
      toast.success(outOfStock ? `${item.name} is paused for ordering today.` : `${item.name} is back on the menu for ordering.`);
    } catch (toggleError) {
      toast.error(errorMessage(toggleError));
      queryClient.invalidateQueries({ queryKey: ['owner'] });
    } finally {
      setBusyId(null);
    }
  };

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('ALL');
  };

  return (
    <>
      <PageHeader
        eyebrow="Daily preparation"
        title="What the kitchen has ready today"
        description="Each active dish starts the business day at its standard quantity. Accepted orders reserve base units atomically; an override changes today only and the standard default returns automatically next business day — no cron job."
        actions={
          <Button variant="secondary" icon={RefreshCw} loading={prepQuery.isFetching && !prepQuery.isLoading} onClick={() => prepQuery.refetch()}>
            Refresh
          </Button>
        }
      />

      {prepQuery.isLoading ? (
        <PageLoading label="Loading today’s preparation board" />
      ) : prepQuery.isError ? (
        <ErrorState title="We could not load today’s preparation" message={errorMessage(prepQuery.error)} onRetry={() => prepQuery.refetch()} />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={CookingPot}
            title="No active dishes to prepare yet"
            description="Add dishes to your menu with a standard daily prepared quantity, and they will appear on this board fresh each business day."
            action={
              <Link to="/owner/menu" className="inline-flex h-10 items-center justify-center rounded-xl bg-brand px-4 text-sm font-semibold text-white transition hover:bg-brand-dark">
                Open the menu
              </Link>
            }
          />
        </Card>
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-line bg-surface px-4 py-3 text-[12.5px] text-muted">
            <span className="inline-flex items-center gap-2 font-semibold text-ink">
              <Clock className="h-4 w-4 text-brand" aria-hidden="true" />
              Business date {formatDateLabel(prepQuery.data.businessDate)}
            </span>
            <span className="hidden sm:inline">·</span>
            <span>
              Cutover at <span className="font-semibold text-ink">{settings?.businessDayStartTime || '00:00'}</span> ({settings?.timezone || 'Asia/Kolkata'})
            </span>
            <span className="hidden sm:inline">·</span>
            <span>Reservations release automatically if a waiter cancels or reduces a dish before preparation starts.</span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Active dishes" value={counts.all} hint="On the menu and on today’s board" icon={CookingPot} tone="ink" />
            <StatCard label="Fully available" value={counts.available} hint="Plenty left for new orders" icon={CircleCheck} tone="success" />
            <StatCard label="Low stock" value={counts.low} hint="Three or fewer portions left on a variant" icon={CircleAlert} tone="amber" />
            <StatCard label="Sold out or paused" value={counts.out} hint="Hidden from QR & waiter ordering" icon={TriangleAlert} tone={counts.out > 0 ? 'danger' : 'ink'} />
          </div>

          <div className="mb-4 mt-6 flex flex-col gap-3 lg:flex-row lg:items-center">
            <SearchInput className="flex-1" value={search} onChange={setSearch} placeholder="Search dishes or portions…" />
            <div className="no-scrollbar overflow-x-auto">
              <Segmented
                size="sm"
                ariaLabel="Filter preparation status"
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { value: 'ALL', label: 'All', count: counts.all },
                  { value: 'AVAILABLE', label: 'Available', count: counts.available },
                  { value: 'LOW', label: 'Low', count: counts.low },
                  { value: 'OUT', label: 'Out', count: counts.out },
                ]}
              />
            </div>
          </div>

          {filtered.length === 0 ? (
            <Card>
              <EmptyState
                icon={Search}
                title="No dishes match these filters"
                description="Try a different search or status filter."
                action={
                  <Button variant="secondary" onClick={clearFilters}>
                    Clear filters
                  </Button>
                }
              />
            </Card>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {filtered.map((item) => (
                <PrepCard
                  key={item.menuItemId}
                  item={item}
                  busy={busyId === item.menuItemId}
                  onAdjust={(entry) => setAdjust({ open: true, item: entry, presetOutOfStock: false })}
                  onQuickToggle={quickToggle}
                />
              ))}
            </div>
          )}

          {filtered.length > 0 ? (
            <p className="mt-5 flex items-start gap-2 text-[12px] leading-relaxed text-muted">
              <UtensilsCrossed className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Opening an accepted ticket reserves the full dish quantity immediately. Prepared quantity can be raised at any time or lowered only to the reserved amount, so accepted tickets are never left short.
            </p>
          ) : null}
        </>
      )}

      <AdjustDialog
        key={`${adjust.open ? 'open' : 'closed'}-${adjust.item?.menuItemId || 'none'}-${adjust.presetOutOfStock ? 'out' : 'normal'}`}
        open={adjust.open}
        item={adjust.item}
        presetOutOfStock={adjust.presetOutOfStock}
        onClose={() => setAdjust({ open: false, item: null, presetOutOfStock: false })}
      />
    </>
  );
}
