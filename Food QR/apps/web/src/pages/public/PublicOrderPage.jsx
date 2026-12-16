import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChefHat,
  ConciergeBell,
  Info,
  MapPin,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
  UtensilsCrossed,
  WifiOff,
  X,
} from 'lucide-react';
import { api, errorMessage } from '../../lib/api.js';
import {
  cn,
  formatDateLabel,
  formatMoney,
  makeIdempotencyKey,
} from '../../lib/format.js';
import {
  BrandMark,
  Button,
  FoodMark,
  InlineAlert,
  Spinner,
  Stepper,
  Textarea,
} from '../../components/ui.jsx';
import { useToast } from '../../components/toast.jsx';
import { useOnlineStatus } from '../../hooks/useOnline.js';

const MAX_QTY = 99;

function maxForVariant(variant) {
  if (variant.availableQuantity === null || variant.availableQuantity === undefined) return MAX_QTY;
  return Math.min(MAX_QTY, Math.max(0, variant.availableQuantity));
}

function variantStockLabel(item, variant) {
  if (item.manualOutOfStock) return { text: 'Not available today', tone: 'muted' };
  if (!variant.available) return { text: 'Sold out', tone: 'danger' };
  if (variant.availableQuantity === null || variant.availableQuantity === undefined) return null;
  if (variant.availableQuantity <= 5) {
    return { text: variant.availableQuantity === 1 ? 'Only 1 left today' : `Only ${variant.availableQuantity} left today`, tone: 'amber' };
  }
  return { text: `${variant.availableQuantity} left today`, tone: 'muted' };
}

/* -------------------------------------------------------------------------- */
/*  Loading & dead-end states                                                  */
/* -------------------------------------------------------------------------- */

function PublicShell({ children }) {
  return (
    <div className="min-h-dvh bg-[#F5F2EB] text-ink">
      <div className="pointer-events-none fixed inset-x-0 top-0 -z-0 h-[320px] bg-[radial-gradient(120%_100%_at_50%_0%,#E7EFE7_0%,rgba(245,242,235,0)_72%)]" aria-hidden="true" />
      <div className="relative z-10">{children}</div>
    </div>
  );
}

function PublicLoading() {
  return (
    <PublicShell>
      <div className="mx-auto max-w-3xl px-4 py-5 sm:px-6" aria-busy="true" aria-label="Loading the menu">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 animate-pulse rounded-[13px] bg-cream" />
          <div className="flex-1 space-y-2">
            <div className="h-4 w-40 animate-pulse rounded-full bg-cream" />
            <div className="h-3 w-24 animate-pulse rounded-full bg-cream/80" />
          </div>
        </div>
        <div className="mt-7 h-36 animate-pulse rounded-[26px] bg-white/70" />
        <div className="mt-5 flex gap-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-9 w-20 animate-pulse rounded-full bg-white/80" />
          ))}
        </div>
        <div className="mt-6 space-y-3.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex gap-4 rounded-3xl border border-line bg-white p-4">
              <div className="h-24 w-24 shrink-0 animate-pulse rounded-2xl bg-cream" />
              <div className="flex-1 space-y-2.5 py-1">
                <div className="h-4 w-36 animate-pulse rounded-full bg-cream" />
                <div className="h-3 w-full animate-pulse rounded-full bg-cream/75" />
                <div className="h-3 w-2/3 animate-pulse rounded-full bg-cream/75" />
              </div>
            </div>
          ))}
        </div>
        <p className="mt-6 flex items-center justify-center gap-2 text-[12.5px] text-muted">
          <Spinner className="h-4 w-4" /> Opening today’s menu…
        </p>
      </div>
    </PublicShell>
  );
}

function InvalidQrScreen() {
  return (
    <PublicShell>
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-5 py-12 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-[22px] bg-white text-muted shadow-card ring-1 ring-line">
          <QrCode className="h-7 w-7" aria-hidden="true" />
        </span>
        <p className="section-label mt-6">Table QR</p>
        <h1 className="mt-2 font-display text-[32px] leading-[1.08] tracking-[-0.02em] text-ink">This QR code isn’t active</h1>
        <p className="mt-3 text-[14.5px] leading-relaxed text-muted">
          The card you scanned may be from an older print, or ordering for this table is paused right now.
        </p>
        <ol className="mt-7 w-full space-y-2.5 text-left">
          {[
            'Check you scanned the QR card standing on your table.',
            'Ask a staff member for a fresh QR card — each table has its own code.',
            'If a code was recently replaced, the old print stops working immediately.',
          ].map((step, index) => (
            <li key={step} className="flex items-start gap-3 rounded-2xl border border-line bg-white px-4 py-3 text-[13px] leading-relaxed text-[#4E5A53] shadow-card">
              <span className="tabular mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[11px] font-bold text-brand-dark">
                {index + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
        <p className="mt-6 flex items-center justify-center gap-2 text-[12.5px] text-muted">
          <UtensilsCrossed className="h-4 w-4" aria-hidden="true" /> Prefer to ask? A server will take your order at the table.
        </p>
        <Link to="/" className="mt-6 inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand-dark underline-offset-4 hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> About Food QR
        </Link>
      </main>
    </PublicShell>
  );
}

/* -------------------------------------------------------------------------- */
/*  Cart sheet                                                                 */
/* -------------------------------------------------------------------------- */

function CartSheet({
  open,
  onClose,
  lines,
  orderNote,
  onOrderNoteChange,
  onQuantityChange,
  onNoteChange,
  onRemove,
  onSubmit,
  submitting,
  error,
  online,
  totalPaise,
  tax,
  tableLabel,
  restaurantName,
}) {
  const panelRef = useRef(null);
  const noteId = 'public-order-note';

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => {
      const target = panelRef.current?.querySelector('[data-sheet-close]');
      target?.focus?.();
    }, 30);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(focusTimer);
    };
  }, [open, submitting, onClose]);

  if (!open) return null;

  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const taxNote = tax?.enabled
    ? tax.pricesIncludeTax
      ? 'Prices include GST. Final totals are confirmed when the kitchen receives your ticket.'
      : 'GST is added when the kitchen receives your ticket.'
    : '';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="presentation">
      <button
        type="button"
        aria-label="Close your order"
        tabIndex={-1}
        className="absolute inset-0 animate-fade cursor-default bg-[#1B2320]/45 backdrop-blur-[2px]"
        onClick={() => {
          if (!submitting) onClose();
        }}
      />
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-sheet-title"
        className="relative flex max-h-[90dvh] w-full animate-rise flex-col overflow-hidden rounded-t-[28px] border border-line bg-[#FBFAF7] shadow-lift sm:max-w-lg sm:rounded-[28px]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line bg-white px-5 pb-4 pt-5">
          <div className="min-w-0">
            <p className="section-label">Your order</p>
            <h2 id="cart-sheet-title" className="mt-1 font-display text-[24px] leading-none tracking-[-0.015em] text-ink">
              {count === 1 ? '1 dish' : `${count} dishes`} for {tableLabel}
            </h2>
            <p className="mt-1.5 truncate text-[12px] text-muted">{restaurantName}</p>
          </div>
          <button
            type="button"
            data-sheet-close
            onClick={() => {
              if (!submitting) onClose();
            }}
            disabled={submitting}
            aria-label="Close your order"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-muted transition hover:bg-cream hover:text-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {lines.length === 0 ? (
            <div className="flex flex-col items-center px-4 py-10 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-cream text-muted">
                <ShoppingBag className="h-5 w-5" aria-hidden="true" />
              </span>
              <p className="mt-3 text-[14px] font-semibold text-ink">Your order is empty</p>
              <p className="mt-1 text-[12.5px] text-muted">Add a dish from today’s menu and it will show up here.</p>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {lines.map((line) => {
                const max = maxForVariant({ availableQuantity: line.availableQuantity });
                const stock = variantStockLabel({ manualOutOfStock: false }, { available: line.available, availableQuantity: line.availableQuantity });
                return (
                  <li key={line.variantId} className="py-3.5 first:pt-0 last:pb-0">
                    <div className="flex items-start gap-3">
                      {line.image ? (
                        <img src={line.image} alt="" className="h-14 w-14 shrink-0 rounded-xl border border-line object-cover" />
                      ) : (
                        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-cream text-muted">
                          <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[14px] font-semibold leading-snug text-ink">{line.dishName}</p>
                            <p className="mt-0.5 text-[12px] text-muted">
                              {line.variantName} · {formatMoney(line.pricePaise)} each
                            </p>
                            {!line.available ? (
                              <p className="mt-1 text-[11.5px] font-semibold text-danger">Sold out now — remove to continue</p>
                            ) : stock && stock.tone === 'amber' ? (
                              <p className="mt-1 text-[11.5px] font-medium text-amber-deep">{stock.text}</p>
                            ) : null}
                          </div>
                          <p className="tabular shrink-0 text-[14px] font-bold text-ink">{formatMoney(line.pricePaise * line.quantity)}</p>
                        </div>
                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <Stepper
                            size="sm"
                            value={line.quantity}
                            min={0}
                            max={Math.max(0, max)}
                            disabled={!line.available}
                            onChange={(quantity) => onQuantityChange(line.variantId, quantity, max)}
                            label={`${line.dishName} ${line.variantName}`}
                          />
                          <button
                            type="button"
                            onClick={() => onRemove(line.variantId)}
                            aria-label={`Remove ${line.dishName} ${line.variantName}`}
                            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] font-semibold text-muted transition hover:bg-danger-soft hover:text-danger"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Remove
                          </button>
                        </div>
                        <label className="sr-only" htmlFor={`line-note-${line.variantId}`}>
                          Note for {line.dishName} {line.variantName}
                        </label>
                        <input
                          id={`line-note-${line.variantId}`}
                          type="text"
                          value={line.note}
                          maxLength={240}
                          placeholder="Kitchen note (optional) — e.g. less spicy"
                          onChange={(event) => onNoteChange(line.variantId, event.target.value)}
                          className="input-base mt-2.5 min-h-9 rounded-xl px-3 py-1.5 text-[12.5px]"
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {lines.length > 0 ? (
            <>
              <div className="mt-4 border-t border-line pt-4">
                <label htmlFor={noteId} className="mb-1.5 block text-[12.5px] font-semibold text-ink">
                  Note for the whole order <span className="font-normal text-muted">(optional)</span>
                </label>
                <Textarea
                  id={noteId}
                  rows={2}
                  maxLength={400}
                  value={orderNote}
                  placeholder="e.g. Bring everything together, no onion in one dish"
                  onChange={(event) => onOrderNoteChange(event.target.value)}
                />
              </div>

              {error ? (
                <InlineAlert tone="danger" className="mt-3.5">
                  {error}
                </InlineAlert>
              ) : null}
            </>
          ) : null}
        </div>

        {lines.length > 0 ? (
          <div className="safe-bottom border-t border-line bg-white px-5 pb-4 pt-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[13px] font-medium text-muted">Estimated total</span>
              <span className="tabular font-display text-[26px] leading-none tracking-[-0.015em] text-ink">{formatMoney(totalPaise)}</span>
            </div>
            {taxNote ? <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">{taxNote}</p> : null}
            {!online ? (
              <p className="mt-2 flex items-center gap-1.5 text-[12px] font-medium text-amber-deep">
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" /> You’re offline — reconnect to send your order.
              </p>
            ) : null}
            <Button type="button" className="mt-3.5 h-12 w-full rounded-2xl text-[14.5px]" loading={submitting} disabled={!online || lines.some((line) => !line.available)} onClick={onSubmit}>
              {submitting ? 'Sending to the kitchen…' : 'Send order to kitchen'}
            </Button>
            <p className="mt-2.5 text-center text-[11.5px] leading-relaxed text-muted">
              Pay at the table or counter — no payment is taken online. Each send creates its own ticket.
            </p>
          </div>
        ) : null}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Confirmation                                                               */
/* -------------------------------------------------------------------------- */

function ConfirmationScreen({ order, restaurant, tableLabel, onOrderMore }) {
  return (
    <PublicShell>
      <main className="mx-auto max-w-xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="animate-rise overflow-hidden rounded-[30px] border border-line bg-white shadow-lift">
          <div className="relative overflow-hidden bg-[#163329] px-6 pb-7 pt-7 text-[#F4EFE2] sm:px-8">
            <div className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full bg-[#2F7A59]/50 blur-2xl" aria-hidden="true" />
            <div className="pointer-events-none absolute -bottom-20 left-10 h-40 w-40 rounded-full bg-[#D99536]/25 blur-2xl" aria-hidden="true" />
            <div className="relative">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/12 text-[#F6E7C4] ring-1 ring-white/15">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </span>
              <p className="mt-5 text-[11.5px] font-bold uppercase tracking-[0.16em] text-[#BFDCCB]">Ticket {order.orderNumber}</p>
              <h1 className="mt-2 font-display text-[34px] leading-[1.05] tracking-[-0.02em] sm:text-[40px]">
                Your ticket is with the team
              </h1>
              <p className="mt-3 max-w-md text-[14px] leading-relaxed text-[#D9E5DC]">
                {restaurant?.name || 'The kitchen'} has received your order for <span className="font-semibold text-white">{order.tableLabel || tableLabel}</span>. Sit back — we’ll bring it to your table.
              </p>
            </div>
          </div>

          <div className="px-6 pb-7 pt-6 sm:px-8">
            <div className="grid grid-cols-3 gap-2.5">
              {[
                { icon: ChefHat, label: 'Kitchen', copy: 'Cooking now' },
                { icon: ConciergeBell, label: 'Service', copy: `To ${order.tableLabel || tableLabel}` },
                { icon: Receipt, label: 'Payment', copy: 'At the table' },
              ].map((step) => (
                <div key={step.label} className="rounded-2xl border border-line bg-[#FBFAF7] px-3 py-3">
                  <step.icon className="h-4 w-4 text-brand" aria-hidden="true" />
                  <p className="mt-2 text-[12px] font-bold text-ink">{step.label}</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-muted">{step.copy}</p>
                </div>
              ))}
            </div>

            <h2 className="section-label mt-6">What you ordered</h2>
            <ul className="mt-2 divide-y divide-line">
              {(order.lines || []).map((line, index) => (
                <li key={`${line.name}-${line.variantName}-${index}`} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold leading-snug text-ink">
                      <span className="tabular mr-1.5 text-brand-dark">{line.quantity}×</span>
                      {line.name}
                      {line.variantName ? <span className="font-normal text-muted"> · {line.variantName}</span> : null}
                    </p>
                    {line.note ? <p className="mt-1 rounded-lg bg-cream/70 px-2 py-1 text-[11.5px] text-muted">“{line.note}”</p> : null}
                  </div>
                  <span className="tabular shrink-0 text-[13px] font-semibold text-ink">{formatMoney(line.totalPaise)}</span>
                </li>
              ))}
            </ul>

            {order.note ? (
              <p className="mt-1 rounded-xl border border-line bg-[#FBFAF7] px-3 py-2.5 text-[12.5px] leading-relaxed text-[#4E5A53]">
                <span className="font-semibold text-ink">Order note:</span> “{order.note}”
              </p>
            ) : null}

            <div className="mt-4 flex items-baseline justify-between gap-3 border-t border-line pt-4">
              <span className="text-[13.5px] font-semibold text-muted">Total</span>
              <span className="tabular font-display text-[28px] leading-none tracking-[-0.015em] text-ink">{formatMoney(order.totalPaise)}</span>
            </div>
            {order.taxPaise > 0 ? <p className="mt-1 text-right text-[11.5px] text-muted">Includes {formatMoney(order.taxPaise)} tax</p> : null}

            <div className="mt-6 flex flex-col gap-2.5">
              <Button type="button" className="h-12 w-full rounded-2xl text-[14.5px]" icon={Plus} onClick={onOrderMore}>
                Order something more
              </Button>
              <p className="text-center text-[11.5px] leading-relaxed text-muted">
                Ordering again creates a separate ticket for the same table. Show ticket <span className="font-semibold text-ink">{order.orderNumber}</span> to staff if you need help.
              </p>
            </div>
          </div>
        </div>
      </main>
    </PublicShell>
  );
}

/* -------------------------------------------------------------------------- */
/*  Page                                                                       */
/* -------------------------------------------------------------------------- */

export function PublicOrderPage() {
  const { token = '' } = useParams();
  const online = useOnlineStatus();
  const toast = useToast();

  const menuQuery = useQuery({
    queryKey: ['public', 'menu', token],
    queryFn: () => api(`/public/qr/${encodeURIComponent(token)}/menu`),
    enabled: Boolean(token),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

  const menu = menuQuery.data;

  useEffect(() => {
    if (!menu?.restaurant?.name) return undefined;
    const previous = document.title;
    document.title = `${menu.restaurant.name} · ${menu.table?.label || 'Table'} menu`;
    return () => {
      document.title = previous;
    };
  }, [menu]);

  const categories = useMemo(() => menu?.categories || [], [menu]);

  const variantIndex = useMemo(() => {
    const map = new Map();
    for (const category of categories) {
      for (const item of category.items) {
        for (const variant of item.variants) map.set(variant.id, { item, variant, categoryId: category.id });
      }
    }
    return map;
  }, [categories]);

  const [cart, setCart] = useState({});
  const [orderNote, setOrderNote] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState('');
  const attemptRef = useRef(null);
  const sectionRefs = useRef(new Map());

  // Drop cart lines whose dish or portion is no longer available after a menu refresh.
  useEffect(() => {
    setCart((old) => {
      let changed = false;
      const next = {};
      for (const [variantId, entry] of Object.entries(old)) {
        const info = variantIndex.get(variantId);
        if (!info || info.item.manualOutOfStock || !info.item.dishAvailable || !info.variant.available) {
          changed = true;
          continue;
        }
        const max = maxForVariant(info.variant);
        const quantity = Math.min(entry.quantity, max);
        if (quantity <= 0) {
          changed = true;
          continue;
        }
        if (quantity !== entry.quantity) changed = true;
        next[variantId] = { ...entry, quantity };
      }
      return changed ? next : old;
    });
  }, [variantIndex]);

  const cartLines = useMemo(() => {
    const lines = [];
    for (const [variantId, info] of variantIndex.entries()) {
      const entry = cart[variantId];
      if (!entry || entry.quantity <= 0) continue;
      lines.push({
        variantId,
        menuItemId: info.item.id,
        dishName: info.item.name,
        variantName: info.variant.name,
        foodType: info.item.foodType,
        image: info.item.images?.[0]?.secureUrl || '',
        pricePaise: info.variant.pricePaise,
        quantity: entry.quantity,
        note: entry.note || '',
        available: Boolean(info.variant.available) && !info.item.manualOutOfStock && Boolean(info.item.dishAvailable),
        availableQuantity: info.variant.availableQuantity,
      });
    }
    return lines;
  }, [cart, variantIndex]);

  const cartCount = useMemo(() => cartLines.reduce((sum, line) => sum + line.quantity, 0), [cartLines]);
  const cartTotalPaise = useMemo(() => cartLines.reduce((sum, line) => sum + line.pricePaise * line.quantity, 0), [cartLines]);
  const hasUnavailable = cartLines.some((line) => !line.available);

  const payload = useMemo(() => {
    if (!cartLines.length || hasUnavailable) return null;
    return {
      items: cartLines.map((line) => ({
        menuItemId: line.menuItemId,
        variantId: line.variantId,
        quantity: line.quantity,
        ...(line.note.trim() ? { note: line.note.trim() } : {}),
      })),
      note: orderNote.trim(),
    };
  }, [cartLines, hasUnavailable, orderNote]);

  const clearSubmitError = () => setSubmitError(null);

  const addVariant = (variantId, max) => {
    const current = cart[variantId]?.quantity || 0;
    if (current >= max) {
      toast.info(max === 0 ? 'That portion just sold out.' : `Only ${max} ${max === 1 ? 'portion is' : 'portions are'} left today.`);
      return;
    }
    setCart((old) => ({
      ...old,
      [variantId]: { quantity: current + 1, note: old[variantId]?.note || '' },
    }));
    clearSubmitError();
  };

  const setVariantQuantity = (variantId, quantity, max) => {
    if (quantity > max) {
      toast.info(max === 0 ? 'That portion just sold out.' : `Only ${max} ${max === 1 ? 'portion is' : 'portions are'} left today.`);
      return;
    }
    setCart((old) => {
      if (quantity <= 0) {
        if (!old[variantId]) return old;
        const next = { ...old };
        delete next[variantId];
        return next;
      }
      return { ...old, [variantId]: { quantity, note: old[variantId]?.note || '' } };
    });
    clearSubmitError();
  };

  const removeLine = (variantId) => {
    setVariantQuantity(variantId, 0, MAX_QTY);
  };

  const setVariantNote = (variantId, note) => {
    setCart((old) => {
      if (!old[variantId]) return old;
      return { ...old, [variantId]: { ...old[variantId], note: note.slice(0, 240) } };
    });
    clearSubmitError();
  };

  const closeSheet = useCallback(() => {
    if (!submitting) setSheetOpen(false);
  }, [submitting]);

  const submitOrder = async () => {
    if (submitting || !payload) return;
    if (!online) {
      setSubmitError('You’re offline. Reconnect to send your order — your cart is safe on this device.');
      return;
    }
    const signature = JSON.stringify(payload);
    if (!attemptRef.current || attemptRef.current.signature !== signature) {
      attemptRef.current = { signature, key: makeIdempotencyKey() };
    }
    const idempotencyKey = attemptRef.current.key;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const data = await api(`/public/qr/${encodeURIComponent(token)}/orders`, {
        method: 'POST',
        body: { idempotencyKey, items: payload.items, note: payload.note },
      });
      setConfirmation(data.order);
      setCart({});
      setOrderNote('');
      setSearch('');
      setSheetOpen(false);
      attemptRef.current = null;
      window.scrollTo?.({ top: 0, behavior: 'smooth' });
    } catch (submitFailure) {
      const code = submitFailure?.code || 'REQUEST_FAILED';
      let message = errorMessage(submitFailure) || 'We could not send your order. Please try again.';
      if (code === 'RATE_LIMITED') {
        message = 'A few orders were just sent from this table. Please wait a minute, then press send again.';
      } else if (code === 'IDEMPOTENCY_KEY_REUSED') {
        attemptRef.current = null;
        message = 'Your order changed while it was being sent. Press send once more and we’ll create the ticket.';
      }
      setSubmitError(message);
      if (code === 'ITEM_UNAVAILABLE' || code === 'INVALID_QUANTITY' || code === 'ORDER_NOT_UNAVAILABLE' || code === 'TABLE_UNAVAILABLE') {
        menuQuery.refetch();
      }
      // Network failures keep the same idempotency key so a retry can never create a duplicate ticket.
    } finally {
      setSubmitting(false);
    }
  };

  const filteredCategories = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return categories;
    return categories
      .map((category) => ({
        ...category,
        items: category.items.filter((item) =>
          `${item.name} ${item.description} ${item.variants.map((variant) => variant.name).join(' ')}`.toLowerCase().includes(term),
        ),
      }))
      .filter((category) => category.items.length > 0);
  }, [categories, search]);

  useEffect(() => {
    if (!filteredCategories.length) {
      setActiveCategory('');
      return;
    }
    if (!filteredCategories.some((category) => category.id === activeCategory)) {
      setActiveCategory(filteredCategories[0].id);
    }
  }, [filteredCategories, activeCategory]);

  useEffect(() => {
    if (!filteredCategories.length) return undefined;
    const onScroll = () => {
      let current = filteredCategories[0].id;
      for (const category of filteredCategories) {
        const node = sectionRefs.current.get(category.id);
        if (node && node.getBoundingClientRect().top <= 170) current = category.id;
      }
      setActiveCategory((old) => (old === current ? old : current));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [filteredCategories]);

  const jumpToCategory = (categoryId) => {
    setActiveCategory(categoryId);
    const node = sectionRefs.current.get(categoryId);
    node?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  const orderMore = () => {
    setConfirmation(null);
    setSubmitError(null);
    attemptRef.current = null;
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };

  if (menuQuery.isLoading) return <PublicLoading />;

  if (menuQuery.isError) {
    if (menuQuery.error?.code === 'QR_INVALID') return <InvalidQrScreen />;
    return (
      <PublicShell>
        <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-5 py-12 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-[22px] bg-white text-muted shadow-card ring-1 ring-line">
            <UtensilsCrossed className="h-7 w-7" aria-hidden="true" />
          </span>
          <p className="section-label mt-6">Menu unavailable</p>
          <h1 className="mt-2 font-display text-[30px] leading-[1.08] tracking-[-0.02em] text-ink">
            {online ? 'We couldn’t open the menu just now' : 'You’re offline'}
          </h1>
          <p className="mt-3 text-[14.5px] leading-relaxed text-muted">
            {online
              ? errorMessage(menuQuery.error) || 'The restaurant server did not answer. Check your connection and try again.'
              : 'Connect to the internet to load today’s menu and send your order.'}
          </p>
          <Button type="button" className="mt-6" icon={RefreshCw} loading={menuQuery.isFetching} onClick={() => menuQuery.refetch()}>
            Try again
          </Button>
          <p className="mt-5 text-[12.5px] text-muted">Or ask a server for a menu — they’ll be happy to help.</p>
        </main>
      </PublicShell>
    );
  }

  if (!menu) return null;

  const restaurant = menu.restaurant || {};
  const tableLabel = menu.table?.label || 'your table';
  const hasMenuItems = categories.some((category) => category.items.length > 0);

  if (confirmation) {
    return <ConfirmationScreen order={confirmation} restaurant={restaurant} tableLabel={tableLabel} onOrderMore={orderMore} />;
  }

  return (
    <PublicShell>
      <header className="sticky top-0 z-30 border-b border-line/80 bg-[#F5F2EB]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 pb-2 pt-2.5 sm:px-6">
          {restaurant.logo?.secureUrl ? (
            <img
              src={restaurant.logo.secureUrl}
              alt={`${restaurant.name} logo`}
              className="h-10 w-10 shrink-0 rounded-[13px] border border-line bg-white object-cover shadow-card"
            />
          ) : (
            <BrandMark size="sm" />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-bold leading-tight tracking-[-0.01em] text-ink">{restaurant.name || 'Restaurant'}</p>
            <p className="truncate text-[11.5px] text-muted">
              {formatDateLabel(menu.businessDate)} · Dine-in menu
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#163329] px-3 py-1.5 text-[12px] font-semibold text-[#F4EFE2]">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            {tableLabel}
          </span>
        </div>
        {categories.length > 0 ? (
          <nav aria-label="Menu categories" className="mx-auto max-w-3xl px-4 pb-2.5 sm:px-6">
            <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
              {filteredCategories.map((category) => {
                const active = activeCategory === category.id;
                return (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => jumpToCategory(category.id)}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition',
                      active
                        ? 'bg-brand text-white shadow-[0_6px_14px_-8px_rgba(27,84,60,.9)]'
                        : 'border border-line bg-white/80 text-[#4E5A53] hover:border-line-strong hover:bg-white hover:text-ink',
                    )}
                  >
                    {category.name}
                  </button>
                );
              })}
              {filteredCategories.length === 0 && search.trim() ? (
                <span className="whitespace-nowrap rounded-full border border-line bg-white/80 px-3.5 py-1.5 text-[12.5px] text-muted">
                  No matches for “{search.trim()}”
                </span>
              ) : null}
            </div>
          </nav>
        ) : null}
      </header>

      <main className="mx-auto max-w-3xl px-4 pb-36 pt-4 sm:px-6 sm:pt-6">
        {!online ? (
          <InlineAlert tone="amber" className="mb-4">
            You’re offline. Today’s menu may be out of date — reconnect to place your order.
          </InlineAlert>
        ) : null}

        {/* Hero */}
        <section className="relative overflow-hidden rounded-[26px] border border-line bg-white px-5 py-6 shadow-card sm:px-7 sm:py-7">
          <div className="pointer-events-none absolute -right-14 -top-16 h-52 w-52 rounded-full bg-[#E7F2EB]" aria-hidden="true" />
          <div className="pointer-events-none absolute -bottom-20 right-16 h-40 w-40 rounded-full bg-[#FFF2DA]/80" aria-hidden="true" />
          <div className="relative">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C9E1D2] bg-brand-soft/70 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.09em] text-brand-dark">
                <Check className="h-3 w-3" aria-hidden="true" /> {tableLabel}
              </span>
              <span className="rounded-full border border-line bg-[#FBFAF7] px-2.5 py-1 text-[11px] font-semibold text-muted">
                Order from your phone
              </span>
            </div>
            <h1 className="mt-3.5 font-display text-[32px] leading-[1.05] tracking-[-0.02em] text-ink sm:text-[40px]">
              What would you like today?
            </h1>
            <p className="mt-2.5 max-w-xl text-[13.5px] leading-relaxed text-[#4E5A53] sm:text-[14px]">
              Fresh from the kitchen at {restaurant.name || 'the restaurant'}. Pick your dishes, send the ticket, and we’ll bring it to {tableLabel}. Dishes disappear as today’s kitchen prep runs out.
            </p>
            {restaurant.address ? (
              <p className="mt-3 flex items-start gap-1.5 text-[12px] leading-relaxed text-muted">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {restaurant.address}
              </p>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2 text-[11.5px] text-muted">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FBFAF7] px-2.5 py-1 ring-1 ring-line">
                <Info className="h-3.5 w-3.5 text-brand" aria-hidden="true" /> No app, no account, no online payment
              </span>
              {menu.tax?.enabled ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FBFAF7] px-2.5 py-1 ring-1 ring-line">
                  <Receipt className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                  {menu.tax.pricesIncludeTax ? 'Prices include GST' : 'GST added on your ticket'}
                </span>
              ) : null}
            </div>
          </div>
        </section>

        {/* Search */}
        {hasMenuItems ? (
          <div className="relative mt-5">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
            <label htmlFor="public-menu-search" className="sr-only">
              Search today’s menu
            </label>
            <input
              id="public-menu-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search dishes, e.g. paneer, kulfi…"
              className="input-base h-11 rounded-2xl pl-10 pr-4 text-[13.5px] shadow-card"
            />
          </div>
        ) : null}

        {/* Menu */}
        {!hasMenuItems ? (
          <div className="mt-6 rounded-[26px] border border-dashed border-line-strong bg-white/70 px-6 py-12 text-center">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-cream text-muted">
              <UtensilsCrossed className="h-6 w-6" aria-hidden="true" />
            </span>
            <h2 className="mt-4 font-display text-[24px] tracking-[-0.015em] text-ink">The menu is being refreshed</h2>
            <p className="mx-auto mt-2 max-w-sm text-[13.5px] leading-relaxed text-muted">
              Dishes aren’t available to order from this table’s QR right now. Please ask a staff member — they can take your order directly.
            </p>
            <Button type="button" variant="secondary" icon={RefreshCw} className="mt-5" loading={menuQuery.isFetching} onClick={() => menuQuery.refetch()}>
              Check again
            </Button>
          </div>
        ) : filteredCategories.length === 0 ? (
          <div className="mt-6 rounded-[26px] border border-dashed border-line-strong bg-white/70 px-6 py-10 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-cream text-muted">
              <Search className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2 className="mt-3.5 text-[16px] font-semibold text-ink">No dishes match “{search.trim()}”</h2>
            <p className="mt-1.5 text-[13px] text-muted">Try a shorter word, or browse the full menu.</p>
            <Button type="button" variant="secondary" className="mt-4" onClick={() => setSearch('')}>
              Clear search
            </Button>
          </div>
        ) : (
          <div className="mt-6 space-y-9">
            {filteredCategories.map((category) => (
              <section
                key={category.id}
                ref={(node) => {
                  if (node) sectionRefs.current.set(category.id, node);
                  else sectionRefs.current.delete(category.id);
                }}
                aria-labelledby={`category-${category.id}`}
                className="scroll-mt-[150px]"
              >
                <div className="mb-3.5 flex items-baseline justify-between gap-3">
                  <h2 id={`category-${category.id}`} className="font-display text-[25px] leading-none tracking-[-0.015em] text-ink">
                    {category.name}
                  </h2>
                  <span className="text-[12px] text-muted">
                    {category.items.length} {category.items.length === 1 ? 'dish' : 'dishes'}
                  </span>
                </div>

                <div className="space-y-3.5">
                  {category.items.map((item) => {
                    const dishGone = item.manualOutOfStock || !item.dishAvailable;
                    return (
                      <article
                        key={item.id}
                        className={cn(
                          'overflow-hidden rounded-[22px] border bg-white p-3.5 shadow-card transition sm:p-4',
                          dishGone ? 'border-line/80 bg-[#FBFAF7]' : 'border-line hover:shadow-lift',
                        )}
                      >
                        <div className="flex gap-3 sm:gap-4">
                          <div className="relative h-[86px] w-[86px] shrink-0 overflow-hidden rounded-2xl bg-cream sm:h-[104px] sm:w-[104px]">
                            {item.images?.[0]?.secureUrl ? (
                              <img
                                src={item.images[0].secureUrl}
                                alt={item.images[0].alt || item.name}
                                loading="lazy"
                                className={cn('h-full w-full object-cover', dishGone && 'opacity-55 saturate-[0.7]')}
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[#B8B2A2]">
                                <UtensilsCrossed className="h-7 w-7" aria-hidden="true" />
                              </div>
                            )}
                            {dishGone ? (
                              <span className="absolute inset-x-1.5 bottom-1.5 rounded-lg bg-[#202623]/82 px-1.5 py-1 text-center text-[9.5px] font-bold uppercase tracking-wide text-white">
                                {item.manualOutOfStock ? 'Unavailable' : 'Sold out'}
                              </span>
                            ) : null}
                          </div>
                          <div className="min-w-0 flex-1 py-0.5">
                            <div className="flex items-start gap-2">
                              <FoodMark type={item.foodType} className="mt-[3px]" />
                              <h3 className={cn('min-w-0 flex-1 text-[15.5px] font-bold leading-snug tracking-[-0.01em] sm:text-[16.5px]', dishGone ? 'text-muted' : 'text-ink')}>
                                {item.name}
                              </h3>
                            </div>
                            {item.description ? (
                              <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-muted sm:line-clamp-3 sm:text-[13px]">
                                {item.description}
                              </p>
                            ) : null}
                            {item.manualOutOfStock ? (
                              <p className="mt-1.5 text-[12px] font-semibold text-danger">Not available today</p>
                            ) : !item.dishAvailable ? (
                              <p className="mt-1.5 text-[12px] font-semibold text-danger">Sold out for today — check back tomorrow</p>
                            ) : null}
                          </div>
                        </div>

                        <div className="mt-3 space-y-1.5">
                          {item.variants.map((variant) => {
                            const inCart = cart[variant.id]?.quantity || 0;
                            const max = maxForVariant(variant);
                            const gone = item.manualOutOfStock || !variant.available;
                            const stock = variantStockLabel(item, variant);

                            if (gone) {
                              return (
                                <div key={variant.id} className="flex items-center justify-between gap-3 rounded-xl border border-line/70 bg-[#FBFAF7] px-3 py-2">
                                  <div className="min-w-0">
                                    <p className="truncate text-[13px] font-semibold text-muted">{variant.name}</p>
                                    <p className="tabular text-[12px] text-muted">{formatMoney(variant.pricePaise)}</p>
                                  </div>
                                  <span className="shrink-0 rounded-full bg-cream px-2.5 py-1 text-[11px] font-semibold text-muted">
                                    {item.manualOutOfStock ? 'Not available today' : 'Sold out'}
                                  </span>
                                </div>
                              );
                            }

                            return (
                              <div
                                key={variant.id}
                                className={cn(
                                  'flex items-center justify-between gap-3 rounded-xl border px-3 py-2 transition',
                                  inCart ? 'border-[#BFDCCB] bg-brand-soft/55' : 'border-line bg-white',
                                )}
                              >
                                <div className="min-w-0">
                                  <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                    <span className="text-[13.5px] font-semibold text-ink">{variant.name}</span>
                                    <span className="tabular text-[13px] font-bold text-ink">{formatMoney(variant.pricePaise)}</span>
                                  </p>
                                  {stock ? (
                                    <p className={cn('mt-0.5 text-[11.5px]', stock.tone === 'amber' ? 'font-semibold text-amber-deep' : 'text-muted')}>
                                      {stock.text}
                                    </p>
                                  ) : null}
                                </div>
                                {inCart > 0 ? (
                                  <Stepper
                                    size="sm"
                                    value={inCart}
                                    min={0}
                                    max={Math.max(1, max)}
                                    onChange={(quantity) => setVariantQuantity(variant.id, quantity, max)}
                                    label={`${item.name} ${variant.name}`}
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => addVariant(variant.id, max)}
                                    disabled={max <= 0}
                                    aria-label={`Add ${item.name} ${variant.name} to your order`}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#163329] px-3.5 text-[12.5px] font-semibold text-[#F6EFE2] transition hover:bg-brand active:scale-[0.97] disabled:cursor-not-allowed disabled:bg-cream disabled:text-muted"
                                  >
                                    <Plus className="h-4 w-4" aria-hidden="true" /> Add
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}

            <footer className="flex flex-col items-center gap-2 border-t border-line/80 pt-6 text-center">
              <p className="flex items-center gap-1.5 text-[12px] text-muted">
                <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" /> Each checkout is your own ticket for {tableLabel}.
              </p>
              <Link to="/" className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-brand-dark/80 underline-offset-4 hover:underline">
                <BrandMark size="sm" /> Powered by Food QR
              </Link>
            </footer>
          </div>
        )}
      </main>

      {/* Sticky cart bar */}
      {cartCount > 0 && !sheetOpen ? (
        <div className="fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-2 sm:px-6">
          <div className="mx-auto max-w-3xl animate-rise">
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="flex w-full items-center justify-between gap-3 rounded-[20px] bg-[#163329] px-4 py-3 text-left text-[#F4EFE2] shadow-lift ring-1 ring-white/10 transition hover:bg-[#1B4033] active:scale-[0.995] sm:px-5"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10">
                  <ShoppingBag className="h-[18px] w-[18px]" aria-hidden="true" />
                  <span className="tabular absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#E1A54A] px-1 text-[10.5px] font-bold text-[#3A2608]">
                    {cartCount}
                  </span>
                </span>
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-bold leading-tight">{cartCount === 1 ? '1 dish in your order' : `${cartCount} dishes in your order`}</span>
                  <span className="tabular mt-0.5 block text-[12px] text-[#BFDCCB]">Estimated {formatMoney(cartTotalPaise)} · {tableLabel}</span>
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#F4EFE2] px-3 py-2 text-[12.5px] font-bold text-[#163329]">
                View order
              </span>
            </button>
          </div>
        </div>
      ) : null}

      <CartSheet
        open={sheetOpen}
        onClose={closeSheet}
        lines={cartLines}
        orderNote={orderNote}
        onOrderNoteChange={(value) => {
          setOrderNote(value.slice(0, 400));
          clearSubmitError();
        }}
        onQuantityChange={setVariantQuantity}
        onNoteChange={setVariantNote}
        onRemove={removeLine}
        onSubmit={submitOrder}
        submitting={submitting}
        error={submitError}
        online={online}
        totalPaise={cartTotalPaise}
        tax={menu.tax}
        tableLabel={tableLabel}
        restaurantName={restaurant.name || 'Restaurant'}
      />
    </PublicShell>
  );
}
