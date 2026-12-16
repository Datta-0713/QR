import { useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Banknote,
  Check,
  Clock,
  CreditCard,
  Download,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Smartphone,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
import { api, downloadPdf, errorMessage } from '../../lib/api.js';
import {
  cn,
  formatDateTime,
  formatMoney,
  formatTime,
  KITCHEN_STATUS_META,
  LINE_STATE_LABELS,
  makeIdempotencyKey,
  SOURCE_LABELS,
} from '../../lib/format.js';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  Modal,
  PageHeader,
  PageLoading,
  SearchInput,
  Segmented,
  Select,
  Stepper,
  Textarea,
} from '../../components/ui.jsx';
import { KitchenStatusBadge, LineStateDot, PaymentBadge, SourceBadge } from '../../components/domain.jsx';
import { useToast } from '../../components/toast.jsx';

const PAYMENT_CHOICES = [
  { value: 'CASH', label: 'Cash', hint: 'Notes at the counter', icon: Banknote },
  { value: 'UPI', label: 'UPI', hint: 'Phone or QR transfer', icon: Smartphone },
  { value: 'CARD', label: 'Card', hint: 'Debit or credit', icon: CreditCard },
  { value: 'OTHER', label: 'Other', hint: 'Voucher, wallet, etc.', icon: Wallet },
];

const PAYMENT_LABELS = Object.fromEntries(PAYMENT_CHOICES.map((choice) => [choice.value, choice.label]));

const STATUS_FILTERS = ['ALL', 'NEW', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'];

/* -------------------------------------------------------------------------- */
/*  Ticket card                                                                */
/* -------------------------------------------------------------------------- */

function OrderLine({ line }) {
  const cancelled = line.state === 'CANCELLED' || line.quantity === 0;
  return (
    <li className="text-[13px]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <span
            className={cn(
              'tabular mt-0.5 inline-flex min-w-7 shrink-0 justify-center rounded-md px-1.5 py-0.5 text-[12px] font-bold',
              cancelled ? 'bg-danger-soft text-danger line-through' : 'bg-cream text-ink',
            )}
          >
            {line.quantity}×
          </span>
          <div className="min-w-0">
            <p className={cn('font-medium leading-snug text-ink', cancelled && 'text-muted line-through decoration-danger/50')}>
              {line.name} <span className="font-normal text-muted">· {line.variantName}</span>
            </p>
            {line.note ? <p className="mt-0.5 text-[12px] italic leading-snug text-muted">“{line.note}”</p> : null}
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {cancelled ? (
                <span className="text-[11.5px] font-semibold text-danger">Cancelled</span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[11.5px] text-muted">
                  <LineStateDot state={line.state} />
                  {LINE_STATE_LABELS[line.state] || line.state}
                </span>
              )}
            </div>
            {line.cancellation ? (
              <p className="mt-1 text-[11.5px] leading-snug text-muted">
                {cancelled
                  ? `Removed ${line.cancellation.removedQuantity}`
                  : `Reduced from ${line.cancellation.originalQuantity} to ${line.cancellation.remainingQuantity}`}{' '}
                by {line.cancellation.byName || 'staff'}
                {line.cancellation.reason ? ` — “${line.cancellation.reason}”` : ''}
              </p>
            ) : null}
          </div>
        </div>
        {!cancelled ? <span className="tabular shrink-0 text-[12.5px] font-semibold text-ink">{formatMoney(line.totalPaise)}</span> : null}
      </div>
    </li>
  );
}

function OrderCard({ order, selected, onToggle, onReceipt, receiptBusy }) {
  const paid = order.paymentStatus === 'PAID';
  const totals = order.totals || {};
  const checkboxId = `pick-${order.id}`;
  return (
    <article
      className={cn(
        'relative flex flex-col rounded-2xl border p-4 shadow-card transition sm:p-5',
        paid
          ? 'border-[#C7DFD0] bg-success-soft/45'
          : selected
            ? 'border-brand bg-[#FFF9F5] ring-2 ring-brand/25'
            : 'border-line bg-surface',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          {paid ? (
            <span className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-success text-white" aria-hidden="true">
              <Check className="h-3 w-3" />
            </span>
          ) : (
            <input
              id={checkboxId}
              type="checkbox"
              checked={selected}
              onChange={() => onToggle(order)}
              aria-label={`Select ticket ${order.orderNumber}`}
              className="mt-0.5 h-[18px] w-[18px] shrink-0 cursor-pointer rounded accent-[#E64A32]"
            />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {paid ? (
                <span className="tabular text-[13.5px] font-bold text-ink">{order.orderNumber}</span>
              ) : (
                <label htmlFor={checkboxId} className="tabular cursor-pointer text-[13.5px] font-bold text-ink">
                  {order.orderNumber}
                </label>
              )}
              <SourceBadge source={order.source} />
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-muted">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {formatTime(order.createdAt)}
              </span>
              <span>{order.createdByName ? `by ${order.createdByName}` : 'Guest checkout'}</span>
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <PaymentBadge status={order.paymentStatus} />
          <KitchenStatusBadge status={order.kitchenStatus} />
        </div>
      </div>

      {order.note ? (
        <p className="mt-3 rounded-xl bg-amber-soft/80 px-3 py-2 text-[12.5px] leading-relaxed text-[#7A4A10]">
          <span className="font-semibold">Guest note:</span> {order.note}
        </p>
      ) : null}

      <ul className="mt-3.5 flex-1 space-y-2.5 border-t border-line/80 pt-3.5">
        {order.lines.map((line) => (
          <OrderLine key={line.id} line={line} />
        ))}
      </ul>

      <div className="mt-4 space-y-1.5 border-t border-line/80 pt-3 text-[13px]">
        {totals.taxPaise > 0 ? (
          <>
            <div className="flex items-center justify-between text-muted">
              <span>Subtotal</span>
              <span className="tabular">{formatMoney((totals.totalPaise || 0) - (totals.taxPaise || 0) + (totals.discountPaise || 0))}</span>
            </div>
            {totals.discountPaise > 0 ? (
              <div className="flex items-center justify-between text-muted">
                <span>Discount</span>
                <span className="tabular">−{formatMoney(totals.discountPaise)}</span>
              </div>
            ) : null}
            <div className="flex items-center justify-between text-muted">
              <span>Tax</span>
              <span className="tabular">{formatMoney(totals.taxPaise)}</span>
            </div>
          </>
        ) : null}
        <div className="flex items-center justify-between">
          <span className="font-semibold text-ink">Total</span>
          <span className="tabular text-[16px] font-bold text-ink">{formatMoney(totals.totalPaise || 0)}</span>
        </div>
      </div>

      {paid ? (
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] text-muted">
            {PAYMENT_LABELS[order.paymentMethod] || order.paymentMethod || 'Paid'} · {formatDateTime(order.paidAt)}
          </span>
          <Button size="sm" variant="secondary" icon={Download} loading={receiptBusy} onClick={() => onReceipt(order)}>
            Receipt PDF
          </Button>
        </div>
      ) : null}
    </article>
  );
}

/* -------------------------------------------------------------------------- */
/*  Manual reception order dialog                                              */
/* -------------------------------------------------------------------------- */

function ManualOrderDialog({ open, onClose }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const tablesQuery = useQuery({ queryKey: ['owner', 'tables'], queryFn: () => api('/owner/tables'), enabled: open });
  const menuQuery = useQuery({ queryKey: ['owner', 'menu'], queryFn: () => api('/owner/menu-items'), enabled: open });

  const [tableId, setTableId] = useState('');
  const [cart, setCart] = useState({});
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTableId('');
    setCart({});
    setNote('');
    setSearch('');
    setError('');
  }, [open]);

  const activeTables = useMemo(() => (tablesQuery.data?.tables || []).filter((table) => table.active), [tablesQuery.data]);
  const categories = useMemo(() => menuQuery.data?.categories || [], [menuQuery.data]);
  const activeCategoryIds = useMemo(() => new Set(categories.filter((category) => category.active !== false).map((category) => category.id)), [categories]);
  const items = useMemo(
    () =>
      (menuQuery.data?.items || []).filter((item) => item.active !== false && (activeCategoryIds.size === 0 || activeCategoryIds.has(item.categoryId))),
    [menuQuery.data, activeCategoryIds],
  );
  const filteredItems = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return items;
    return items.filter((item) => `${item.name} ${item.categoryName} ${item.description}`.toLowerCase().includes(term));
  }, [items, search]);

  const lines = useMemo(() => Object.values(cart).filter((line) => line.quantity > 0), [cart]);
  const payloadSignature = useMemo(
    () =>
      JSON.stringify({
        tableId,
        note: note.trim(),
        items: lines.map((line) => ({ menuItemId: line.menuItemId, variantId: line.variantId, quantity: line.quantity })),
      }),
    [tableId, note, lines],
  );
  const idempotencyRef = useRef(makeIdempotencyKey());
  useEffect(() => {
    // Any change to the payload starts a new checkout attempt; a failed retry keeps the same key.
    idempotencyRef.current = makeIdempotencyKey();
  }, [payloadSignature]);

  const setQuantity = (item, variant, nextQuantity) => {
    const key = `${item.id}:${variant.id}`;
    setCart((old) => {
      const next = { ...old };
      if (nextQuantity <= 0) delete next[key];
      else next[key] = { key, menuItemId: item.id, variantId: variant.id, name: item.name, variantName: variant.name, pricePaise: variant.pricePaise, quantity: nextQuantity };
      return next;
    });
    setError('');
  };

  const totalPaise = lines.reduce((sum, line) => sum + line.pricePaise * line.quantity, 0);

  const onSubmit = async () => {
    if (submitting) return;
    if (!tableId) {
      setError('Choose the table this order is for.');
      return;
    }
    if (!lines.length) {
      setError('Add at least one dish to the order.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const payload = {
        tableId,
        idempotencyKey: idempotencyRef.current,
        items: lines.map((line) => ({ menuItemId: line.menuItemId, variantId: line.variantId, quantity: line.quantity })),
        ...(note.trim() ? { note: note.trim() } : {}),
      };
      const data = await api('/owner/orders/manual', { method: 'POST', body: payload });
      await queryClient.invalidateQueries({ queryKey: ['owner'] });
      toast.success(`Reception order ${data.order.orderNumber} sent to the kitchen for ${data.order.tableLabel}.`);
      onClose();
    } catch (submitError) {
      setError(errorMessage(submitError));
      if (submitError?.code === 'ITEM_UNAVAILABLE' || submitError?.code === 'TABLE_UNAVAILABLE') {
        queryClient.invalidateQueries({ queryKey: ['owner'] });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={submitting ? () => {} : onClose}
      size="xl"
      title="New reception order"
      description="Punched in at the counter. It enters the same kitchen pipeline as QR and waiter orders."
      footer={
        <>
          <div className="mr-auto hidden text-[13px] text-muted sm:block">
            {lines.length ? `${lines.reduce((sum, line) => sum + line.quantity, 0)} items · estimated ${formatMoney(totalPaise)}` : 'No dishes added yet'}
          </div>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={onSubmit} loading={submitting} icon={Plus}>
            Send to kitchen{lines.length ? ` · ${formatMoney(totalPaise)}` : ''}
          </Button>
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[1.12fr_0.88fr]">
        <div className="min-w-0">
          {error ? (
            <InlineAlert tone="danger" className="mb-4">
              {error}
            </InlineAlert>
          ) : null}
          <Field label="Table" htmlFor="manual-table" required>
            <Select id="manual-table" value={tableId} onChange={(event) => { setTableId(event.target.value); setError(''); }}>
              <option value="">{tablesQuery.isLoading ? 'Loading tables…' : 'Choose a table'}</option>
              {activeTables.map((table) => (
                <option key={table.id} value={table.id}>
                  {table.label}
                </option>
              ))}
            </Select>
          </Field>

          <div className="mt-4">
            <SearchInput value={search} onChange={setSearch} placeholder="Search dishes or categories…" />
          </div>

          <div className="mt-3 max-h-[300px] space-y-2 overflow-y-auto pr-1 lg:max-h-[380px]">
            {menuQuery.isLoading ? (
              <p className="py-8 text-center text-sm text-muted">Loading the menu…</p>
            ) : menuQuery.isError ? (
              <InlineAlert tone="danger">
                {errorMessage(menuQuery.error)}{' '}
                <button type="button" className="font-semibold underline" onClick={() => menuQuery.refetch()}>
                  Retry
                </button>
              </InlineAlert>
            ) : filteredItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line-strong py-8 text-center text-sm text-muted">No active dishes match “{search}”.</div>
            ) : (
              filteredItems.map((item) => {
                const activeVariants = item.variants.filter((variant) => variant.active !== false);
                if (!activeVariants.length) return null;
                return (
                  <div key={item.id} className="rounded-2xl border border-line bg-[#FBF6EE] px-3.5 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13.5px] font-semibold leading-snug text-ink">{item.name}</p>
                      <span className="shrink-0 rounded-full bg-cream px-2 py-0.5 text-[10.5px] font-medium text-muted">{item.stockUnit}</span>
                    </div>
                    <div className="mt-2 space-y-1.5">
                      {activeVariants.map((variant) => {
                        const key = `${item.id}:${variant.id}`;
                        const quantity = cart[key]?.quantity || 0;
                        return (
                          <div key={variant.id} className="flex items-center justify-between gap-2">
                            <span className="min-w-0 truncate text-[12.5px] text-ink-soft">
                              {variant.name} <span className="tabular font-semibold text-ink">· {formatMoney(variant.pricePaise)}</span>
                            </span>
                            {quantity > 0 ? (
                              <Stepper size="sm" value={quantity} min={0} max={99} onChange={(value) => setQuantity(item, variant, value)} label={`${item.name} ${variant.name} quantity`} />
                            ) : (
                              <button
                                type="button"
                                onClick={() => setQuantity(item, variant, 1)}
                                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-[#F5D2C8] bg-brand-soft px-2.5 text-[12px] font-semibold text-brand-dark transition hover:bg-[#f7d9d1]"
                              >
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="min-w-0 rounded-2xl border border-line bg-[#FBF6EE] p-4">
          <h3 className="text-[13px] font-bold uppercase tracking-[0.1em] text-muted">Order summary</h3>
          {lines.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-line-strong px-4 py-8 text-center">
              <UtensilsCrossed className="mx-auto h-5 w-5 text-muted" aria-hidden="true" />
              <p className="mt-2 text-[13px] text-muted">Add dishes from the menu on the left.</p>
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {lines.map((line) => (
                <li key={line.key} className="py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold leading-snug text-ink">{line.name}</p>
                      <p className="mt-0.5 text-[11.5px] text-muted">{line.variantName}</p>
                    </div>
                    <span className="tabular shrink-0 text-[13px] font-semibold text-ink">{formatMoney(line.pricePaise * line.quantity)}</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between">
                    <Stepper size="sm" value={line.quantity} min={0} max={99} onChange={(value) => setQuantity({ id: line.menuItemId, name: line.name }, { id: line.variantId, name: line.variantName, pricePaise: line.pricePaise }, value)} label={`${line.name} quantity`} />
                    <button type="button" onClick={() => setQuantity({ id: line.menuItemId }, { id: line.variantId }, 0)} className="text-[12px] font-medium text-danger hover:underline">
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-3 border-t border-line pt-3">
            <Field label="Kitchen note (optional)" htmlFor="manual-note">
              <Textarea id="manual-note" rows={2} maxLength={400} placeholder="Allergies, Jain preference, no onion…" value={note} onChange={(event) => setNote(event.target.value)} />
            </Field>
            <div className="mt-3 flex items-center justify-between text-[14px]">
              <span className="font-semibold text-ink">Estimated total</span>
              <span className="tabular font-bold text-ink">{formatMoney(totalPaise)}</span>
            </div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted">Final totals and any tax are calculated by the server when the ticket is created.</p>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*  Settlement dialog & receipt prompt                                         */
/* -------------------------------------------------------------------------- */

function SettleDialog({ open, onClose, tableLabel, orders, submitting, error, onConfirm }) {
  const [method, setMethod] = useState('CASH');
  useEffect(() => {
    if (open) setMethod('CASH');
  }, [open]);
  const total = orders.reduce((sum, order) => sum + (order.totals?.totalPaise || 0), 0);
  return (
    <Modal
      open={open}
      onClose={submitting ? () => {} : onClose}
      size="md"
      title={`Settle ${orders.length} selected ${orders.length === 1 ? 'ticket' : 'tickets'}`}
      description={`${tableLabel} — only the tickets listed below will be marked paid.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Not yet
          </Button>
          <Button onClick={() => onConfirm(method)} loading={submitting}>
            Mark paid · {formatMoney(total)}
          </Button>
        </>
      }
    >
      {error ? (
        <InlineAlert tone="danger" className="mb-4">
          {error}
        </InlineAlert>
      ) : null}
      <div className="rounded-2xl border border-line bg-[#FBF6EE] p-4">
        <ul className="space-y-2">
          {orders.map((order) => (
            <li key={order.id} className="flex items-center justify-between gap-3 text-[13.5px]">
              <span className="min-w-0">
                <span className="tabular font-semibold text-ink">{order.orderNumber}</span>
                <span className="ml-2 text-muted">{formatTime(order.createdAt)}</span>
              </span>
              <span className="tabular font-semibold text-ink">{formatMoney(order.totals?.totalPaise || 0)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
          <span className="text-[13.5px] font-semibold text-ink">Total to collect</span>
          <span className="tabular text-[22px] font-extrabold leading-none text-ink">{formatMoney(total)}</span>
        </div>
      </div>

      <fieldset className="mt-5">
        <legend className="mb-2 text-[13px] font-semibold text-ink">Payment method</legend>
        <div className="grid grid-cols-2 gap-2.5">
          {PAYMENT_CHOICES.map((choice) => {
            const active = method === choice.value;
            return (
              <label
                key={choice.value}
                className={cn(
                  'flex cursor-pointer items-start gap-2.5 rounded-2xl border px-3.5 py-3 transition',
                  active ? 'border-brand bg-brand-soft/70 ring-1 ring-brand' : 'border-line bg-surface hover:bg-cream/50',
                )}
              >
                <input type="radio" name="payment-method" value={choice.value} checked={active} onChange={() => setMethod(choice.value)} className="mt-1 h-4 w-4 accent-[#E64A32]" />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[13.5px] font-semibold text-ink">
                    <choice.icon className="h-4 w-4 text-muted" aria-hidden="true" />
                    {choice.label}
                  </span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-muted">{choice.hint}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <p className="mt-4 text-[12px] leading-relaxed text-muted">
        Paid tickets stay on the board in green. This request is safe to retry: already-paid selections are never counted twice.
      </p>
    </Modal>
  );
}

function ReceiptPromptDialog({ prompt, onClose, onReceipt, busyId, gstInvoice }) {
  const orders = prompt?.orders || [];
  const [downloadingAll, setDownloadingAll] = useState(false);
  const downloadAll = async () => {
    setDownloadingAll(true);
    try {
      for (const order of orders) {
        // Sequential so browser download blockers allow every file.
        await onReceipt(order, { silent: true });
      }
    } finally {
      setDownloadingAll(false);
    }
  };
  return (
    <Modal
      open={Boolean(prompt)}
      onClose={downloadingAll ? () => {} : onClose}
      size="md"
      title="Tickets settled"
      description={`The ${orders.length === 1 ? 'ticket is' : 'tickets are'} marked paid and included in today’s sales.`}
      footer={
        <>
          {orders.length > 1 ? (
            <Button variant="secondary" icon={Download} loading={downloadingAll} onClick={downloadAll}>
              Download all
            </Button>
          ) : null}
          <Button onClick={onClose} disabled={downloadingAll}>
            Done
          </Button>
        </>
      }
    >
      <ul className="divide-y divide-line rounded-2xl border border-line bg-[#FBF6EE] px-4">
        {orders.map((order) => (
          <li key={order.id} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="text-[13.5px] font-semibold text-ink">
                {order.tableLabel} <span className="tabular font-normal text-muted">· {order.orderNumber}</span>
              </p>
              <p className="tabular mt-0.5 text-[12px] text-muted">{formatMoney(order.totals?.totalPaise || 0)} · {PAYMENT_LABELS[order.paymentMethod] || order.paymentMethod}</p>
            </div>
            <Button size="sm" variant="secondary" icon={Download} loading={busyId === order.id} onClick={() => onReceipt(order)}>
              {gstInvoice ? 'Tax invoice' : 'Receipt'} PDF
            </Button>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[12.5px] leading-relaxed text-muted">
        {gstInvoice
          ? 'GST is enabled and the restaurant is registered, so paid tickets print as a tax invoice with GSTIN.'
          : 'A simple payment receipt is available for each paid ticket. Tax invoices are only issued when GST is enabled and registered in Settings.'}
      </p>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*  Page                                                                       */
/* -------------------------------------------------------------------------- */

export function OrdersPage() {
  const { settings, refresh } = useOutletContext();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const ordersQuery = useQuery({ queryKey: ['owner', 'orders'], queryFn: () => api('/owner/orders/today') });
  const orders = useMemo(() => ordersQuery.data?.orders || [], [ordersQuery.data]);

  const [manualOpen, setManualOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [payFilter, setPayFilter] = useState('ALL');
  const [selection, setSelection] = useState({ tableId: null, ids: [] });
  const [settleOpen, setSettleOpen] = useState(false);
  const [settling, setSettling] = useState(false);
  const [settleError, setSettleError] = useState('');
  const [receiptPrompt, setReceiptPrompt] = useState(null);
  const [receiptBusyId, setReceiptBusyId] = useState(null);

  const statusFilter = searchParams.get('status') || 'ALL';
  const tableFilter = searchParams.get('table') || 'ALL';

  // `/owner/orders?new=1` opens the reception dialog once, then tidies the URL.
  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setManualOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const updateParam = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'ALL') next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true });
  };

  const clearFilters = () => {
    setQuery('');
    setPayFilter('ALL');
    const next = new URLSearchParams(searchParams);
    next.delete('status');
    next.delete('table');
    setSearchParams(next, { replace: true });
  };

  // Drop selected tickets that were settled elsewhere or are no longer on the board.
  useEffect(() => {
    setSelection((old) => {
      if (!old.tableId || old.ids.length === 0) return old;
      const stillUnpaid = new Set(orders.filter((order) => order.tableId === old.tableId && order.paymentStatus === 'UNPAID').map((order) => order.id));
      const kept = old.ids.filter((id) => stillUnpaid.has(id));
      if (kept.length === old.ids.length) return old;
      return kept.length ? { tableId: old.tableId, ids: kept } : { tableId: null, ids: [] };
    });
  }, [orders]);

  const tableOptions = useMemo(() => {
    const map = new Map();
    for (const order of orders) map.set(order.tableId, order.tableLabel);
    return [...map.entries()].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  }, [orders]);

  const baseFiltered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== 'ALL' && order.kitchenStatus !== statusFilter) return false;
      if (tableFilter !== 'ALL' && order.tableId !== tableFilter) return false;
      if (!term) return true;
      const haystack = [
        order.orderNumber,
        order.tableLabel,
        SOURCE_LABELS[order.source] || order.source,
        order.createdByName,
        ...order.lines.map((line) => `${line.name} ${line.variantName}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [orders, query, statusFilter, tableFilter]);

  const counts = useMemo(
    () => ({
      all: baseFiltered.length,
      unpaid: baseFiltered.filter((order) => order.paymentStatus === 'UNPAID').length,
      paid: baseFiltered.filter((order) => order.paymentStatus === 'PAID').length,
    }),
    [baseFiltered],
  );

  const filtered = useMemo(() => {
    if (payFilter === 'ALL') return baseFiltered;
    return baseFiltered.filter((order) => order.paymentStatus === payFilter);
  }, [baseFiltered, payFilter]);

  const groups = useMemo(() => {
    const map = new Map();
    for (const order of filtered) {
      const group = map.get(order.tableId) || { tableId: order.tableId, tableLabel: order.tableLabel, orders: [] };
      group.orders.push(order);
      map.set(order.tableId, group);
    }
    return [...map.values()]
      .map((group) => ({
        ...group,
        orders: [...group.orders].sort((a, b) => {
          if (a.paymentStatus !== b.paymentStatus) return a.paymentStatus === 'UNPAID' ? -1 : 1;
          return new Date(a.createdAt) - new Date(b.createdAt);
        }),
        unpaidCount: group.orders.filter((order) => order.paymentStatus === 'UNPAID').length,
        unpaidTotalPaise: group.orders.filter((order) => order.paymentStatus === 'UNPAID').reduce((sum, order) => sum + (order.totals?.totalPaise || 0), 0),
      }))
      .sort((a, b) => a.tableLabel.localeCompare(b.tableLabel, undefined, { numeric: true }));
  }, [filtered]);

  const selectedOrders = useMemo(() => orders.filter((order) => selection.ids.includes(order.id)), [orders, selection.ids]);
  const selectedTotal = selectedOrders.reduce((sum, order) => sum + (order.totals?.totalPaise || 0), 0);
  const selectedTableLabel = selectedOrders[0]?.tableLabel || '';

  const toggleOrder = (order) => {
    if (order.paymentStatus !== 'UNPAID') return;
    if (selection.tableId && selection.tableId !== order.tableId) {
      toast.info(`Selection moved to ${order.tableLabel}. Tickets are settled one table at a time.`);
      setSelection({ tableId: order.tableId, ids: [order.id] });
      return;
    }
    setSelection((old) => {
      const ids = old.ids.includes(order.id) ? old.ids.filter((id) => id !== order.id) : [...old.ids, order.id];
      return ids.length ? { tableId: order.tableId, ids } : { tableId: null, ids: [] };
    });
  };

  const openSettle = () => {
    setSettleError('');
    setSettleOpen(true);
  };

  const handleSettle = async (paymentMethod) => {
    if (settling || !selection.tableId || selection.ids.length === 0) return;
    setSettling(true);
    setSettleError('');
    try {
      const result = await api('/owner/orders/mark-paid', {
        method: 'POST',
        body: { tableId: selection.tableId, orderIds: selection.ids, paymentMethod },
      });
      await queryClient.invalidateQueries({ queryKey: ['owner'] });
      if (result.alreadyPaid) toast.success('Those tickets were already paid — totals were left unchanged.');
      else toast.success(`Settled ${result.orders.length} ${result.orders.length === 1 ? 'ticket' : 'tickets'} · ${formatMoney(result.totalPaise)}`);
      setSettleOpen(false);
      setSelection({ tableId: null, ids: [] });
      if (settings?.receipt?.askAfterPayment !== false && result.orders?.length) {
        setReceiptPrompt({ orders: result.orders });
      }
    } catch (settleFailure) {
      setSettleError(errorMessage(settleFailure));
      if (['ORDER_NOT_UNPAID', 'ORDER_CHANGED', 'ORDER_TABLE_MISMATCH', 'ORDER_NOT_CURRENT_DAY'].includes(settleFailure?.code)) {
        queryClient.invalidateQueries({ queryKey: ['owner'] });
      }
    } finally {
      setSettling(false);
    }
  };

  const handleReceipt = async (order, { silent = false } = {}) => {
    setReceiptBusyId(order.id);
    try {
      await downloadPdf(`/owner/orders/${order.id}/receipt.pdf`, `food-qr-receipt-${order.orderNumber}.pdf`);
      if (!silent) toast.success(`Receipt for ${order.orderNumber} downloaded.`);
      return true;
    } catch (downloadError) {
      toast.error(errorMessage(downloadError));
      return false;
    } finally {
      setReceiptBusyId(null);
    }
  };

  const gstInvoice = Boolean(settings?.tax?.enabled && settings?.tax?.gstRegistered);
  const activeFilters = Boolean(query.trim()) || payFilter !== 'ALL' || statusFilter !== 'ALL' || tableFilter !== 'ALL';

  return (
    <>
      <PageHeader
        eyebrow="Orders"
        title="Today’s tickets"
        description="Every checkout is its own ticket, grouped by table. Paid tickets stay visible with a calm green marker; only the unpaid tickets you tick are settled."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={() => refresh()} loading={ordersQuery.isFetching && !ordersQuery.isLoading}>
              Refresh
            </Button>
            <Button icon={Plus} onClick={() => setManualOpen(true)}>
              New order
            </Button>
          </>
        }
      />

      <Card className="mb-5 p-4 sm:p-5">
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto] lg:items-center">
          <SearchInput value={query} onChange={setQuery} placeholder="Search ticket, table, dish or staff…" />
          <div className="no-scrollbar overflow-x-auto">
            <Segmented
              ariaLabel="Filter by payment"
              value={payFilter}
              onChange={setPayFilter}
              options={[
                { value: 'ALL', label: 'All', count: counts.all },
                { value: 'UNPAID', label: 'Unpaid', count: counts.unpaid },
                { value: 'PAID', label: 'Paid', count: counts.paid },
              ]}
            />
          </div>
          <Select aria-label="Filter by kitchen status" value={statusFilter} onChange={(event) => updateParam('status', event.target.value)} className="lg:w-[178px]">
            {STATUS_FILTERS.map((status) => (
              <option key={status} value={status}>
                {status === 'ALL' ? 'All kitchen states' : KITCHEN_STATUS_META[status]?.label || status}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by table" value={tableFilter} onChange={(event) => updateParam('table', event.target.value)} className="lg:w-[168px]">
            <option value="ALL">All tables</option>
            {tableOptions.map((table) => (
              <option key={table.id} value={table.id}>
                {table.label}
              </option>
            ))}
          </Select>
        </div>
        {activeFilters ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-muted">
            <span>
              Showing {filtered.length} of {orders.length} tickets today.
            </span>
            <button type="button" onClick={clearFilters} className="font-semibold text-brand-dark underline-offset-2 hover:underline">
              Clear filters
            </button>
          </div>
        ) : null}
      </Card>

      {ordersQuery.isLoading ? (
        <PageLoading label="Loading today’s tickets" />
      ) : ordersQuery.isError ? (
        <ErrorState title="We could not load today’s tickets" message={errorMessage(ordersQuery.error)} onRetry={() => ordersQuery.refetch()} />
      ) : orders.length === 0 ? (
        <Card>
          <EmptyState
            icon={Receipt}
            title="No tickets yet today"
            description="When a guest orders from a table QR or your team punches in an order, it will appear here immediately."
            action={
              <Button icon={Plus} onClick={() => setManualOpen(true)}>
                Create a reception order
              </Button>
            }
          />
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={Search}
            title="No tickets match these filters"
            description="Try a different search, or clear the filters to see every ticket for today."
            action={
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        </Card>
      ) : (
        <div className={cn('space-y-8', selection.ids.length > 0 && 'pb-20')}>
          {groups.map((group) => (
            <section key={group.tableId} aria-label={`Tickets for ${group.tableLabel}`}>
              <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-[22px] font-extrabold leading-none tracking-[-0.02em] text-ink">{group.tableLabel}</h2>
                  <Badge tone="neutral">
                    {group.orders.length} {group.orders.length === 1 ? 'ticket' : 'tickets'}
                  </Badge>
                  {group.unpaidCount > 0 ? <Badge tone="amber">{group.unpaidCount} unpaid · {formatMoney(group.unpaidTotalPaise)}</Badge> : <Badge tone="success">All settled</Badge>}
                </div>
                {selection.tableId === group.tableId && selection.ids.length > 0 ? (
                  <span className="text-[12px] font-semibold text-brand-dark">{selection.ids.length} selected</span>
                ) : null}
              </div>
              <div className="grid gap-4 xl:grid-cols-2">
                {group.orders.map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    selected={selection.ids.includes(order.id)}
                    onToggle={toggleOrder}
                    onReceipt={handleReceipt}
                    receiptBusy={receiptBusyId === order.id}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {selection.ids.length > 0 ? (
        <div className="no-print fixed bottom-4 left-1/2 z-40 w-[calc(100%-1.5rem)] max-w-2xl -translate-x-1/2 lg:left-[calc(50%+134px)]">
          <div className="animate-rise flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-espresso px-4 py-3 text-butter shadow-lift">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-amber">
                <Receipt className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold">
                  {selection.ids.length} {selection.ids.length === 1 ? 'ticket' : 'tickets'} · {selectedTableLabel}
                </p>
                <p className="tabular text-[12px] text-[#C9B9A6]">{formatMoney(selectedTotal)} selected</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelection({ tableId: null, ids: [] })}
                aria-label="Clear selection"
                className="flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-[12.5px] font-semibold text-[#D7C9BA] transition hover:bg-white/10 hover:text-butter"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                Clear
              </button>
              <button
                type="button"
                onClick={openSettle}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-butter px-4 text-[13.5px] font-bold text-espresso transition hover:bg-white"
              >
                Settle selected
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <SettleDialog
        open={settleOpen}
        onClose={() => setSettleOpen(false)}
        tableLabel={selectedTableLabel}
        orders={selectedOrders}
        submitting={settling}
        error={settleError}
        onConfirm={handleSettle}
      />
      <ReceiptPromptDialog
        prompt={receiptPrompt}
        onClose={() => setReceiptPrompt(null)}
        onReceipt={handleReceipt}
        busyId={receiptBusyId}
        gstInvoice={gstInvoice}
      />
      <ManualOrderDialog open={manualOpen} onClose={() => setManualOpen(false)} />
    </>
  );
}
