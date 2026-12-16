import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { apiRequest, errorMessage, isSessionError } from '../api.js';
import {
  Banner,
  Button,
  Card,
  EmptyBlock,
  Field,
  Input,
  LoadingBlock,
  Pill,
  SectionTitle,
  Segmented,
  SheetModal,
  StatusPill,
  Stepper,
} from '../components.js';
import { StaffHeader } from '../StaffHeader.js';
import { useRealtimeFeed } from '../realtime.js';
import { createSpeechAnnouncer } from '../speech.js';
import { loadVoicePref, saveVoicePref } from '../storage.js';
import {
  colors,
  formatDateLabel,
  formatTime,
  makeIdempotencyKey,
  radius,
  SOURCE_LABELS,
  statusOf,
} from '../theme.js';

const MAX_QTY = 99;

const FILTERS = [
  { value: 'ALL', label: 'All' },
  { value: 'NEW', label: 'New' },
  { value: 'PREPARING', label: 'Preparing' },
  { value: 'READY', label: 'Ready to serve' },
  { value: 'SERVED', label: 'Served' },
];

// Conflicts that mean the ticket changed underneath us: close the sheet, explain, and refetch.
const CONFLICT_CODES = new Set([
  'KITCHEN_STARTED',
  'ORDER_ALREADY_PAID',
  'LINE_ALREADY_CANCELLED',
  'LINE_CANCELLED',
  'ORDER_NOT_CURRENT_DAY',
]);

function maxForVariant(variant) {
  if (variant?.availableQuantity === null || variant?.availableQuantity === undefined) return MAX_QTY;
  return Math.min(MAX_QTY, Math.max(0, variant.availableQuantity));
}

function variantStockLabel(item, variant) {
  if (item.manualOutOfStock) return null;
  if (!variant.available) return { text: 'Sold out', tone: 'danger' };
  if (variant.availableQuantity === null || variant.availableQuantity === undefined) return null;
  if (variant.availableQuantity <= 5) {
    return {
      text: variant.availableQuantity === 1 ? 'Only 1 left today' : `Only ${variant.availableQuantity} left today`,
      tone: 'amber',
    };
  }
  return { text: `${variant.availableQuantity} left today`, tone: 'muted' };
}

function FoodDot({ type = 'VEG' }) {
  const color =
    type === 'NON_VEG' ? colors.danger : type === 'EGG' ? colors.amberDeep : type === 'OTHER' ? colors.muted : colors.success;
  return (
    <View style={[styles.foodDotOuter, { borderColor: color }]} accessibilityLabel={type === 'NON_VEG' ? 'Non-vegetarian' : 'Vegetarian'}>
      <View style={[styles.foodDotInner, { backgroundColor: color }]} />
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*  Edit / cancel line sheet                                                   */
/* -------------------------------------------------------------------------- */

function EditLineSheet({ order, line, onClose, onSaveQuantity, onCancelLine, onDone, onConflict }) {
  const [mode, setMode] = useState('edit');
  const [quantity, setQuantity] = useState(line.quantity);
  const [reason, setReason] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const locked = line.state !== 'NEW';

  const handleFailure = (result) => {
    if (result?.session) return;
    if (result?.closeSheet) {
      onConflict(result.message);
      return;
    }
    setError(result?.message || 'Something went wrong. Please try again.');
  };

  const saveQuantity = async () => {
    if (saving || locked || quantity === line.quantity) return;
    setSaving(true);
    setError('');
    const result = await onSaveQuantity(quantity, reason.trim());
    setSaving(false);
    if (result?.ok) {
      onDone(
        result.changed === false
          ? 'No change was needed.'
          : `${line.name} is now ${quantity}× on ticket #${order.orderNumber} (${order.tableLabel}). Today’s stock was updated.`,
      );
      return;
    }
    handleFailure(result);
  };

  const confirmCancel = async () => {
    if (saving || locked) return;
    setSaving(true);
    setError('');
    const result = await onCancelLine(cancelReason.trim());
    setSaving(false);
    if (result?.ok) {
      onDone(
        `Removed ${line.quantity}× ${line.name}${line.variantName ? ` (${line.variantName})` : ''} from ticket #${order.orderNumber}. Stock was released and the kitchen was notified.`,
      );
      return;
    }
    handleFailure(result);
  };

  const subtitle = `${order.tableLabel} · Ticket #${order.orderNumber}${line.variantName ? ` · ${line.variantName}` : ''}`;

  if (mode === 'cancel') {
    return (
      <SheetModal
        visible
        title="Cancel this item?"
        subtitle={subtitle}
        onClose={saving ? undefined : onClose}
        footer={
          <View style={styles.sheetFooterRow}>
            <Button
              label="Keep item"
              variant="secondary"
              onPress={() => {
                setMode('edit');
                setError('');
              }}
              disabled={saving}
              style={{ flex: 1 }}
            />
            <Button
              label={saving ? 'Cancelling…' : 'Yes, cancel item'}
              variant="danger"
              onPress={confirmCancel}
              loading={saving}
              disabled={saving || locked}
              style={{ flex: 1.4 }}
            />
          </View>
        }
      >
        {locked ? (
          <Banner
            tone="amber"
            title="Too late to cancel"
            message="The kitchen has already started preparing this item. Ask the kitchen before changing it."
            style={{ marginBottom: 12 }}
          />
        ) : null}
        <View style={styles.cancelSummary}>
          <View style={styles.qtyBox}>
            <Text style={styles.qtyText}>{line.quantity}×</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cancelDish}>{line.name}</Text>
            {line.variantName ? <Text style={styles.cancelVariant}>{line.variantName}</Text> : null}
          </View>
        </View>
        <Text style={styles.cancelCopy}>
          This removes the item from ticket #{order.orderNumber}, releases today’s stock once, and tells the kitchen. It cannot be undone — the guest would need a new item added by the kitchen.
        </Text>
        <Field label="Reason (optional)" style={{ marginTop: 14 }}>
          <Input
            value={cancelReason}
            onChangeText={(value) => {
              setCancelReason(value.slice(0, 240));
              setError('');
            }}
            placeholder="e.g. Guest changed their mind"
            maxLength={240}
            editable={!saving && !locked}
          />
        </Field>
        {error ? <Banner tone="danger" message={error} style={{ marginTop: 4 }} /> : null}
      </SheetModal>
    );
  }

  return (
    <SheetModal
      visible
      title={line.name}
      subtitle={subtitle}
      onClose={saving ? undefined : onClose}
      footer={
        <View>
          <View style={styles.sheetFooterRow}>
            <Button label="Close" variant="secondary" onPress={onClose} disabled={saving} style={{ flex: 1 }} />
            <Button
              label={saving ? 'Saving…' : 'Save quantity'}
              variant="primary"
              onPress={saveQuantity}
              loading={saving}
              disabled={saving || locked || quantity === line.quantity}
              style={{ flex: 1.4 }}
            />
          </View>
          <Button
            label="Cancel this item instead…"
            variant="danger"
            size="sm"
            onPress={() => {
              setMode('cancel');
              setError('');
            }}
            disabled={saving || locked}
            style={{ marginTop: 10 }}
          />
        </View>
      }
    >
      {locked ? (
        <Banner
          tone="amber"
          title="The kitchen has started"
          message="This item can no longer be changed or cancelled from here. Speak to the kitchen if something is wrong."
          style={{ marginBottom: 12 }}
        />
      ) : null}

      <View style={styles.editNowRow}>
        <View>
          <Text style={styles.editLabel}>On this ticket now</Text>
          <Text style={styles.editNowValue}>
            {line.quantity} × {line.name}
            {line.variantName ? ` · ${line.variantName}` : ''}
          </Text>
        </View>
        {line.note ? <Text style={styles.editNote}>“{line.note}”</Text> : null}
      </View>

      <View style={styles.editQtyRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.editQtyLabel}>New quantity</Text>
          <Text style={styles.editQtyHint}>
            {quantity === line.quantity
              ? 'Use + or − to change the quantity.'
              : quantity > line.quantity
                ? 'Extra portions are reserved from today’s remaining stock when you save.'
                : 'Released stock goes back to today’s remaining quantity when you save.'}
          </Text>
        </View>
        <Stepper
          value={quantity}
          min={1}
          max={MAX_QTY}
          disabled={saving || locked}
          onChange={(value) => {
            setQuantity(value);
            setError('');
          }}
          label={`${line.name} quantity`}
        />
      </View>

      <Field label="Reason (optional)" hint="Kept in the ticket history together with your name and the time." style={{ marginBottom: 10 }}>
        <Input
          value={reason}
          onChangeText={(value) => {
            setReason(value.slice(0, 240));
            setError('');
          }}
          placeholder="e.g. Guest wants one portion instead of two"
          maxLength={240}
          editable={!saving && !locked}
        />
      </Field>

      {error ? <Banner tone="danger" message={error} style={{ marginTop: 2 }} /> : null}
    </SheetModal>
  );
}

/* -------------------------------------------------------------------------- */
/*  Screen                                                                     */
/* -------------------------------------------------------------------------- */

export function WaiterScreen({ session, onSignOut, onUnauthorized }) {
  const token = session?.token || '';
  const staff = session?.staff || {};
  const insets = useSafeAreaInsets();

  const [tab, setTab] = useState('tickets');
  const [orders, setOrders] = useState([]);
  const [businessDate, setBusinessDate] = useState('');
  const [tables, setTables] = useState([]);
  const [menu, setMenu] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [busyLine, setBusyLine] = useState('');
  const [editTarget, setEditTarget] = useState(null);
  const [voiceEnabled, setVoiceEnabled] = useState(true);

  // New order state
  const [selectedTableId, setSelectedTableId] = useState('');
  const [cart, setCart] = useState({});
  const [orderNote, setOrderNote] = useState('');
  const [cartOpen, setCartOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const attemptRef = useRef(null);

  // One speech announcer for the lifetime of the screen; the ref tracks the latest voice switch.
  const [announcer] = useState(() => createSpeechAnnouncer());
  const voiceRef = useRef(voiceEnabled);
  useEffect(() => {
    voiceRef.current = voiceEnabled;
  }, [voiceEnabled]);

  useEffect(() => {
    let active = true;
    loadVoicePref().then((pref) => {
      if (active) {
        setVoiceEnabled(pref !== false);
        voiceRef.current = pref !== false;
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const toggleVoice = useCallback(() => {
    setVoiceEnabled((old) => {
      const next = !old;
      voiceRef.current = next;
      saveVoicePref(next);
      if (!next) announcer.clear();
      return next;
    });
  }, [announcer]);

  useEffect(() => () => announcer.clear(), [announcer]);

  /* ----------------------------- data loading ----------------------------- */

  const fetchOrders = useCallback(async () => {
    try {
      const data = await apiRequest('/orders/today', { token });
      setOrders(data?.orders || []);
      setBusinessDate(data?.businessDate || '');
      return { ok: true };
    } catch (failure) {
      if (isSessionError(failure)) {
        onUnauthorized?.();
        return { ok: false, session: true };
      }
      return { ok: false, error: failure };
    }
  }, [token, onUnauthorized]);

  const fetchMenu = useCallback(async () => {
    try {
      const data = await apiRequest('/menu', { token });
      setMenu(data || null);
      return { ok: true };
    } catch (failure) {
      if (isSessionError(failure)) {
        onUnauthorized?.();
        return { ok: false, session: true };
      }
      return { ok: false, error: failure };
    }
  }, [token, onUnauthorized]);

  const fetchTables = useCallback(async () => {
    try {
      const data = await apiRequest('/tables', { token });
      setTables(data?.tables || []);
      return { ok: true };
    } catch (failure) {
      if (isSessionError(failure)) {
        onUnauthorized?.();
        return { ok: false, session: true };
      }
      return { ok: false, error: failure };
    }
  }, [token, onUnauthorized]);

  const syncAll = useCallback(
    async ({ manual = false } = {}) => {
      if (manual) {
        setRefreshing(true);
        setActionError('');
      }
      const [orderResult, menuResult, tableResult] = await Promise.all([fetchOrders(), fetchMenu(), fetchTables()]);
      const firstError = orderResult.error || menuResult.error || tableResult.error;
      setLoadError(firstError ? errorMessage(firstError) : '');
      setLoading(false);
      if (manual) setRefreshing(false);
    },
    [fetchOrders, fetchMenu, fetchTables],
  );

  useEffect(() => {
    syncAll();
  }, [syncAll]);

  const pollTick = useCallback(() => {
    fetchOrders();
    fetchMenu();
  }, [fetchOrders, fetchMenu]);

  const handleEvent = useCallback(
    (event) => {
      const type = String(event?.type || '');
      if (type.startsWith('order:')) fetchOrders();
      else if (type.startsWith('dish:') || type.startsWith('daily-preparation:')) fetchMenu();
      announcer.announce(event, { enabled: voiceRef.current, rate: 0.92, volume: 1 });
    },
    [fetchOrders, fetchMenu, announcer],
  );

  const realtimeStatus = useRealtimeFeed({
    token,
    enabled: Boolean(token),
    onEvent: handleEvent,
    onRefresh: pollTick,
  });

  /* ------------------------------- derived -------------------------------- */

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

  const selectedTable = useMemo(
    () => tables.find((table) => table.id === selectedTableId) || null,
    [tables, selectedTableId],
  );

  // Drop cart lines whose dish or portion disappeared or is no longer available.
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

  // If the selected table is removed or deactivated, clear the selection.
  useEffect(() => {
    if (selectedTableId && !selectedTable) setSelectedTableId('');
  }, [selectedTableId, selectedTable]);

  const cartLines = useMemo(() => {
    const lines = [];
    for (const [variantId, info] of variantIndex.entries()) {
      const entry = cart[variantId];
      if (!entry || entry.quantity <= 0) continue;
      const available = !info.item.manualOutOfStock && Boolean(info.item.dishAvailable) && Boolean(info.variant.available);
      lines.push({
        variantId,
        menuItemId: info.item.id,
        dishName: info.item.name,
        variantName: info.variant.name,
        quantity: entry.quantity,
        note: entry.note || '',
        available,
        availableQuantity: info.variant.availableQuantity,
      });
    }
    return lines;
  }, [cart, variantIndex]);

  const cartCount = useMemo(() => cartLines.reduce((sum, line) => sum + line.quantity, 0), [cartLines]);
  const cartHasUnavailable = cartLines.some((line) => !line.available);

  const payload = useMemo(() => {
    if (!cartLines.length || cartHasUnavailable) return null;
    return {
      items: cartLines.map((line) => ({
        menuItemId: line.menuItemId,
        variantId: line.variantId,
        quantity: line.quantity,
        ...(line.note.trim() ? { note: line.note.trim() } : {}),
      })),
      note: orderNote.trim(),
    };
  }, [cartLines, cartHasUnavailable, orderNote]);

  const lineCounts = useMemo(() => {
    const result = { ALL: 0, NEW: 0, PREPARING: 0, READY: 0, SERVED: 0 };
    for (const order of orders) {
      let hasActive = false;
      for (const line of order.lines || []) {
        if (line.state === 'CANCELLED') continue;
        hasActive = true;
        if (result[line.state] !== undefined) result[line.state] += 1;
      }
      if (hasActive) result.ALL += 1;
    }
    return result;
  }, [orders]);

  const tableGroups = useMemo(() => {
    const map = new Map();
    for (const order of orders) {
      const active = (order.lines || []).filter((line) => line.state !== 'CANCELLED');
      if (!active.length) continue;
      if (filter !== 'ALL' && !active.some((line) => line.state === filter)) continue;
      if (!map.has(order.tableId)) {
        map.set(order.tableId, { tableId: order.tableId, tableLabel: order.tableLabel, orders: [] });
      }
      map.get(order.tableId).orders.push(order);
    }
    const tableOrder = new Map(tables.map((table, index) => [table.id, index]));
    const groups = Array.from(map.values());
    for (const group of groups) {
      group.orders.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    }
    groups.sort((a, b) => {
      const indexA = tableOrder.has(a.tableId) ? tableOrder.get(a.tableId) : 999;
      const indexB = tableOrder.has(b.tableId) ? tableOrder.get(b.tableId) : 999;
      if (indexA !== indexB) return indexA - indexB;
      return String(a.tableLabel).localeCompare(String(b.tableLabel));
    });
    return groups;
  }, [orders, tables, filter]);

  const editOrder = useMemo(
    () => (editTarget ? orders.find((order) => order.id === editTarget.orderId) || null : null),
    [orders, editTarget],
  );
  const editLine = useMemo(
    () => (editOrder && editTarget ? editOrder.lines.find((line) => line.id === editTarget.lineId) || null : null),
    [editOrder, editTarget],
  );
  useEffect(() => {
    if (editTarget && (!editOrder || !editLine)) setEditTarget(null);
  }, [editTarget, editOrder, editLine]);

  /* ------------------------------ mutations ------------------------------- */

  const applyLineChange = useCallback(
    async (request) => {
      try {
        const data = await request();
        if (data?.order) {
          setOrders((old) => old.map((entry) => (entry.id === data.order.id ? data.order : entry)));
        }
        return { ok: true, changed: Boolean(data?.changed) };
      } catch (failure) {
        if (isSessionError(failure)) {
          onUnauthorized?.();
          return { ok: false, session: true, message: '' };
        }
        const code = failure?.code || '';
        return {
          ok: false,
          code,
          message: errorMessage(failure),
          closeSheet: CONFLICT_CODES.has(code),
        };
      }
    },
    [onUnauthorized],
  );

  const saveLineQuantity = useCallback(
    (orderId, lineId, quantity, reason) =>
      applyLineChange(() =>
        apiRequest(`/orders/${orderId}/items/${lineId}/quantity`, {
          method: 'PATCH',
          body: { quantity, reason },
          token,
        }),
      ),
    [applyLineChange, token],
  );

  const cancelOrderLine = useCallback(
    (orderId, lineId, reason) =>
      applyLineChange(() =>
        apiRequest(`/orders/${orderId}/items/${lineId}/cancel`, {
          method: 'POST',
          body: { reason },
          token,
        }),
      ),
    [applyLineChange, token],
  );

  const openEdit = useCallback((orderId, lineId) => {
    setActionError('');
    setNotice('');
    setEditTarget({ orderId, lineId });
  }, []);

  const closeEdit = useCallback(() => setEditTarget(null), []);

  const finishEdit = useCallback((message) => {
    setEditTarget(null);
    setNotice(message);
  }, []);

  const handleEditConflict = useCallback(
    (message) => {
      setEditTarget(null);
      setActionError(message);
      fetchOrders();
    },
    [fetchOrders],
  );

  const serveLine = useCallback(
    async (order, line) => {
      if (busyLine) return;
      const key = `${order.id}:${line.id}`;
      setBusyLine(key);
      setActionError('');
      setNotice('');
      try {
        const data = await apiRequest(`/orders/${order.id}/items/${line.id}/status`, {
          method: 'PATCH',
          body: { state: 'SERVED' },
          token,
        });
        if (data?.order) {
          setOrders((old) => old.map((entry) => (entry.id === data.order.id ? data.order : entry)));
        }
        setNotice(`${line.name} for ${order.tableLabel} marked served.`);
      } catch (failure) {
        if (isSessionError(failure)) {
          onUnauthorized?.();
          return;
        }
        setActionError(errorMessage(failure));
        fetchOrders();
      } finally {
        setBusyLine('');
      }
    },
    [busyLine, token, onUnauthorized, fetchOrders],
  );

  /* ------------------------------ cart helpers ----------------------------- */

  const clearSubmitError = () => setSubmitError('');

  const addVariant = useCallback(
    (variantId) => {
      const info = variantIndex.get(variantId);
      if (!info) return;
      const max = maxForVariant(info.variant);
      const current = cart[variantId]?.quantity || 0;
      if (current >= max) {
        setActionError(max === 0 ? 'That portion is sold out today.' : `Only ${max} ${max === 1 ? 'portion is' : 'portions are'} left today.`);
        return;
      }
      setCart((old) => ({ ...old, [variantId]: { quantity: current + 1, note: old[variantId]?.note || '' } }));
      clearSubmitError();
    },
    [variantIndex, cart],
  );

  const setVariantQuantity = useCallback(
    (variantId, quantity) => {
      const info = variantIndex.get(variantId);
      const max = info ? maxForVariant(info.variant) : MAX_QTY;
      if (quantity > max) {
        setActionError(max === 0 ? 'That portion is sold out today.' : `Only ${max} ${max === 1 ? 'portion is' : 'portions are'} left today.`);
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
    },
    [variantIndex],
  );

  const setVariantNote = useCallback((variantId, note) => {
    setCart((old) => {
      if (!old[variantId]) return old;
      return { ...old, [variantId]: { ...old[variantId], note: note.slice(0, 240) } };
    });
    clearSubmitError();
  }, []);

  const submitOrder = async () => {
    if (submitting) return;
    if (!selectedTableId || !selectedTable) {
      setSubmitError('Choose a table before sending the order.');
      return;
    }
    if (!payload) {
      setSubmitError(
        cartHasUnavailable
          ? 'One of your dishes is no longer available today. Remove it before sending.'
          : 'Add at least one dish to the order.',
      );
      return;
    }
    const signature = JSON.stringify({ tableId: selectedTableId, items: payload.items, note: payload.note });
    if (!attemptRef.current || attemptRef.current.signature !== signature) {
      attemptRef.current = { signature, key: makeIdempotencyKey() };
    }
    const idempotencyKey = attemptRef.current.key;
    setSubmitting(true);
    setSubmitError('');
    setActionError('');
    setNotice('');
    try {
      const data = await apiRequest('/orders/manual', {
        method: 'POST',
        token,
        body: { tableId: selectedTableId, idempotencyKey, items: payload.items, note: payload.note },
      });
      if (data?.order) {
        setOrders((old) => {
          const exists = old.some((entry) => entry.id === data.order.id);
          return exists ? old.map((entry) => (entry.id === data.order.id ? data.order : entry)) : [...old, data.order];
        });
        setConfirmation({ orderNumber: data.order.orderNumber, tableLabel: data.order.tableLabel });
      }
      setCart({});
      setOrderNote('');
      setCartOpen(false);
      setSelectedTableId('');
      attemptRef.current = null;
    } catch (failure) {
      if (isSessionError(failure)) {
        onUnauthorized?.();
        return;
      }
      const code = failure?.code || '';
      if (code === 'IDEMPOTENCY_KEY_REUSED') {
        attemptRef.current = null;
        setSubmitError('The order changed while it was being sent. Press send again to create the ticket.');
      } else {
        setSubmitError(errorMessage(failure));
        if (code === 'ITEM_UNAVAILABLE' || code === 'INVALID_QUANTITY' || code === 'TABLE_UNAVAILABLE' || code === 'ORDER_NOT_UNAVAILABLE') {
          fetchMenu();
          fetchOrders();
          if (code === 'TABLE_UNAVAILABLE') fetchTables();
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  /* -------------------------------- render -------------------------------- */

  const header = (
    <StaffHeader
      eyebrow="Floor"
      title="Service floor"
      name={staff.name || 'Waiter'}
      employeeCode={staff.employeeCode || ''}
      status={realtimeStatus}
      voiceEnabled={voiceEnabled}
      onToggleVoice={toggleVoice}
      onSignOut={onSignOut}
    />
  );

  if (loading) {
    return (
      <View style={styles.root}>
        {header}
        <LoadingBlock label="Loading today’s tickets and menu…" />
      </View>
    );
  }

  const banners = (
    <>
      {notice ? <Banner tone="success" message={notice} onDismiss={() => setNotice('')} style={{ marginBottom: 10 }} /> : null}
      {actionError ? (
        <Banner tone="danger" title="Couldn’t complete that" message={actionError} onDismiss={() => setActionError('')} style={{ marginBottom: 10 }} />
      ) : null}
      {loadError ? (
        <Banner
          tone="amber"
          title="Some data may be out of date"
          message={loadError}
          onDismiss={() => setLoadError('')}
          style={{ marginBottom: 10 }}
          action={<Button label="Retry" variant="secondary" size="sm" onPress={() => syncAll({ manual: true })} />}
        />
      ) : null}
    </>
  );

  const tabOptions = [
    { value: 'tickets', label: lineCounts.ALL ? `Tickets · ${lineCounts.ALL}` : 'Tickets' },
    { value: 'new', label: cartCount ? `New order · ${cartCount}` : 'New order' },
  ];

  return (
    <View style={styles.root}>
      {header}
      <View style={styles.tabWrap}>
        <Segmented options={tabOptions} value={tab} onChange={setTab} />
      </View>

      {tab === 'tickets' ? (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 34 }]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => syncAll({ manual: true })}
              tintColor={colors.brand}
              colors={[colors.brand]}
            />
          }
        >
          <View style={styles.dateRow}>
            <Text style={styles.dateLabel}>{businessDate ? formatDateLabel(businessDate) : 'Today'}</Text>
            <Text style={styles.dateMeta}>Tickets only · edit before the kitchen starts</Text>
          </View>
          {banners}

          <View style={styles.chipWrap}>
            {FILTERS.map((entry) => {
              const active = entry.value === filter;
              return (
                <Pressable
                  key={entry.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Show ${entry.label.toLowerCase()}`}
                  onPress={() => setFilter(entry.value)}
                  style={[styles.chip, active ? styles.chipActive : null]}
                >
                  <Text style={[styles.chipText, active ? styles.chipTextActive : null]}>
                    {entry.label} · {lineCounts[entry.value] ?? 0}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {tableGroups.length === 0 ? (
            <EmptyBlock
              title={filter === 'ALL' ? 'No tickets yet today' : `Nothing ${filter === 'READY' ? 'ready to serve' : filter.toLowerCase()} right now`}
              message={
                filter === 'ALL'
                  ? 'Table QR orders appear here automatically. You can also take an order from the New order tab.'
                  : 'Try another view — tickets update here as the kitchen works through them.'
              }
              actionLabel={filter === 'ALL' ? 'Take an order' : 'Show all tickets'}
              onAction={filter === 'ALL' ? () => setTab('new') : () => setFilter('ALL')}
            />
          ) : (
            <View style={{ gap: 18 }}>
              {tableGroups.map((group) => (
                <View key={group.tableId}>
                  <View style={styles.tableGroupHead}>
                    <View style={styles.tableBadge}>
                      <Text style={styles.tableBadgeText} numberOfLines={1}>
                        {group.tableLabel}
                      </Text>
                    </View>
                    <Text style={styles.tableGroupMeta}>
                      {group.orders.length === 1 ? '1 ticket' : `${group.orders.length} tickets`}
                    </Text>
                  </View>

                  <View style={{ gap: 10 }}>
                    {group.orders.map((order) => {
                      const orderStatus = order.kitchenStatus || statusOf(order.lines);
                      return (
                        <Card key={order.id} style={styles.ticketCard}>
                          <View style={styles.ticketHead}>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={styles.ticketNumber}>Ticket #{order.orderNumber}</Text>
                              <Text style={styles.ticketMeta} numberOfLines={1}>
                                {SOURCE_LABELS[order.source] || order.source} · {formatTime(order.createdAt)}
                                {order.createdByName ? ` · ${order.createdByName}` : ''}
                              </Text>
                            </View>
                            <StatusPill state={orderStatus} />
                          </View>

                          {order.note ? (
                            <View style={styles.noteBox}>
                              <Text style={styles.noteText}>Note: {order.note}</Text>
                            </View>
                          ) : null}

                          <View style={{ marginTop: 4 }}>
                            {(order.lines || []).map((line, index) => {
                              const cancelled = line.state === 'CANCELLED';
                              const busy = busyLine === `${order.id}:${line.id}`;
                              const canServe = line.state === 'READY';
                              const canEdit = line.state === 'NEW';
                              return (
                                <View
                                  key={line.id}
                                  style={[
                                    styles.lineRow,
                                    index === 0 ? null : styles.lineDivider,
                                    cancelled ? { opacity: 0.62 } : null,
                                  ]}
                                >
                                  <View style={[styles.qtyBox, cancelled ? { backgroundColor: colors.cream } : null]}>
                                    <Text style={[styles.qtyText, cancelled ? { color: colors.muted } : null]}>{line.quantity}×</Text>
                                  </View>
                                  <View style={{ flex: 1, minWidth: 0 }}>
                                    <Text style={[styles.lineName, cancelled ? styles.strike : null]}>
                                      {line.name}
                                      {line.variantName ? <Text style={styles.lineVariantInline}> · {line.variantName}</Text> : null}
                                    </Text>
                                    {line.note ? <Text style={styles.lineNote}>“{line.note}”</Text> : null}
                                    {line.cancellation ? (
                                      <Text style={styles.lineMeta}>
                                        {line.cancellation.removedQuantity} removed by {line.cancellation.byName || 'staff'}
                                        {line.cancellation.reason ? ` · ${line.cancellation.reason}` : ''}
                                      </Text>
                                    ) : null}
                                    <View style={styles.lineFooter}>
                                      <StatusPill state={line.state} />
                                      {canServe ? (
                                        <Button
                                          label="Mark served"
                                          variant="primary"
                                          size="sm"
                                          loading={busy}
                                          disabled={Boolean(busyLine) && !busy}
                                          onPress={() => serveLine(order, line)}
                                          style={{ marginLeft: 8 }}
                                        />
                                      ) : null}
                                      {canEdit ? (
                                        <Button
                                          label="Edit"
                                          variant="secondary"
                                          size="sm"
                                          onPress={() => openEdit(order.id, line.id)}
                                          style={{ marginLeft: 8 }}
                                        />
                                      ) : null}
                                      {line.state === 'PREPARING' ? (
                                        <Text style={styles.lockedHint}>In the kitchen · can’t be changed now</Text>
                                      ) : null}
                                    </View>
                                  </View>
                                </View>
                              );
                            })}
                          </View>
                        </Card>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: cartCount > 0 && !cartOpen ? insets.bottom + 128 : insets.bottom + 34 },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => syncAll({ manual: true })}
              tintColor={colors.brand}
              colors={[colors.brand]}
            />
          }
        >
          {banners}

          <Card style={styles.pickerCard}>
            <Text style={styles.stepLabel}>1 · Choose the table</Text>
            {tables.length === 0 ? (
              <Text style={styles.mutedText}>No active tables yet. Ask the owner to add tables in the dashboard.</Text>
            ) : (
              <View style={styles.tableChips}>
                {tables.map((table) => {
                  const active = selectedTableId === table.id;
                  return (
                    <Pressable
                      key={table.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`Order for ${table.label}`}
                      onPress={() => {
                        setSelectedTableId(table.id);
                        clearSubmitError();
                      }}
                      style={[styles.tableChip, active ? styles.tableChipActive : null]}
                    >
                      <Text style={[styles.tableChipText, active ? styles.tableChipTextActive : null]} numberOfLines={1}>
                        {table.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
            {tables.length > 0 && !selectedTableId ? (
              <Text style={styles.pickerHint}>Pick the table first, then add dishes below.</Text>
            ) : null}
          </Card>

          <SectionTitle
            style={{ marginTop: 20 }}
            right={selectedTable ? <Pill label={selectedTable.label} tone="forest" /> : null}
          >
            2 · Add dishes
          </SectionTitle>

          {!menu ? (
            <EmptyBlock title="Menu unavailable" message="Pull down to refresh and try loading today’s menu again." />
          ) : categories.length === 0 ? (
            <EmptyBlock title="No dishes on the menu yet" message="Ask the owner to add categories and dishes." />
          ) : (
            <View style={{ gap: 18 }}>
              {categories.map((category) => (
                <View key={category.id}>
                  <Text style={styles.categoryTitle}>{category.name}</Text>
                  <View style={{ gap: 10 }}>
                    {category.items.map((item) => {
                      const dishGone = item.manualOutOfStock || !item.dishAvailable;
                      return (
                        <Card key={item.id} style={[styles.dishCard, dishGone ? { backgroundColor: colors.surfaceMuted } : null]}>
                          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                            <FoodDot type={item.foodType} />
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={[styles.dishName, dishGone ? { color: colors.muted } : null]}>{item.name}</Text>
                              {item.description ? (
                                <Text style={styles.dishDescription} numberOfLines={2}>
                                  {item.description}
                                </Text>
                              ) : null}
                            </View>
                          </View>

                          {item.manualOutOfStock ? (
                            <Text style={styles.dishGoneText}>Not available today</Text>
                          ) : !item.dishAvailable ? (
                            <Text style={styles.dishGoneText}>Sold out for today — check back tomorrow</Text>
                          ) : null}

                          <View style={{ marginTop: 10, gap: 7 }}>
                            {item.variants.map((variant) => {
                              const inCart = cart[variant.id]?.quantity || 0;
                              const max = maxForVariant(variant);
                              const gone = dishGone || !variant.available || max <= 0;
                              const stock = variantStockLabel(item, variant);
                              return (
                                <View
                                  key={variant.id}
                                  style={[styles.variantRow, inCart > 0 ? styles.variantRowActive : null]}
                                >
                                  <View style={{ flex: 1, minWidth: 0 }}>
                                    <Text style={[styles.variantName, gone ? { color: colors.muted } : null]} numberOfLines={1}>
                                      {variant.name}
                                    </Text>
                                    {gone ? (
                                      <Text style={styles.variantGone}>
                                        {item.manualOutOfStock ? 'Not available today' : 'Sold out'}
                                      </Text>
                                    ) : stock ? (
                                      <Text style={[styles.variantStock, stock.tone === 'amber' ? { color: colors.amberDeep, fontWeight: '700' } : null]}>
                                        {stock.text}
                                      </Text>
                                    ) : null}
                                  </View>
                                  {gone ? (
                                    <Pill label="Unavailable" tone="neutral" />
                                  ) : inCart > 0 ? (
                                    <Stepper
                                      value={inCart}
                                      min={0}
                                      max={Math.max(1, max)}
                                      onChange={(value) => setVariantQuantity(variant.id, value)}
                                      label={`${item.name} ${variant.name}`}
                                    />
                                  ) : (
                                    <Button
                                      label="Add"
                                      variant="primary"
                                      size="sm"
                                      onPress={() => addVariant(variant.id)}
                                      style={{ minWidth: 68 }}
                                    />
                                  )}
                                </View>
                              );
                            })}
                          </View>
                        </Card>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}

      {/* Sticky cart bar (New order tab only) */}
      {tab === 'new' && cartCount > 0 && !cartOpen ? (
        <View style={[styles.cartBarWrap, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Review order, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}`}
            onPress={() => {
              setCartOpen(true);
              setSubmitError('');
            }}
            style={styles.cartBar}
          >
            <View style={styles.cartCount}>
              <Text style={styles.cartCountText}>{cartCount}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.cartBarTitle}>
                {cartCount === 1 ? '1 item' : `${cartCount} items`} ready to send
              </Text>
              <Text style={styles.cartBarSub} numberOfLines={1}>
                {selectedTable ? selectedTable.label : 'Choose a table first'} · Tap to review
              </Text>
            </View>
            <View style={styles.cartBarCta}>
              <Text style={styles.cartBarCtaText}>Review</Text>
            </View>
          </Pressable>
        </View>
      ) : null}

      {/* Review & send sheet */}
      <SheetModal
        visible={cartOpen}
        title={selectedTable ? `New order · ${selectedTable.label}` : 'New order'}
        subtitle={`${cartCount === 1 ? '1 item' : `${cartCount} items`} · sent to the kitchen as a new ticket`}
        onClose={submitting ? undefined : () => setCartOpen(false)}
        footer={
          <View>
            <Button
              label={
                submitting
                  ? 'Sending to the kitchen…'
                  : `Send to kitchen${cartCount ? ` · ${cartCount} ${cartCount === 1 ? 'item' : 'items'}` : ''}`
              }
              variant="primary"
              loading={submitting}
              disabled={submitting || !selectedTableId || !payload}
              onPress={submitOrder}
              style={{ minHeight: 50, borderRadius: 15 }}
            />
            <Text style={styles.sheetFootNote}>
              Pay at the table or counter — no payment is taken in this app. Each send creates its own ticket.
            </Text>
          </View>
        }
      >
        {!selectedTableId ? (
          <Banner
            tone="amber"
            message="No table selected. Close this sheet, choose the table at the top of the New order tab, then come back."
            style={{ marginBottom: 12 }}
          />
        ) : null}

        {cartLines.length === 0 ? (
          <Text style={styles.mutedText}>Your order is empty. Add a dish from the menu.</Text>
        ) : (
          <View>
            {cartLines.map((line) => {
              const max = maxForVariant({ availableQuantity: line.availableQuantity });
              return (
                <View key={line.variantId} style={styles.cartLine}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.cartLineName}>{line.dishName}</Text>
                      <Text style={styles.cartLineVariant}>{line.variantName}</Text>
                      {!line.available ? (
                        <Text style={styles.cartLineGone}>Sold out now — remove to continue</Text>
                      ) : null}
                    </View>
                    <Stepper
                      value={line.quantity}
                      min={0}
                      max={Math.max(1, max)}
                      disabled={!line.available}
                      onChange={(value) => setVariantQuantity(line.variantId, value)}
                      label={`${line.dishName} ${line.variantName}`}
                    />
                  </View>
                  <Input
                    value={line.note}
                    onChangeText={(value) => setVariantNote(line.variantId, value)}
                    placeholder="Kitchen note (optional) — e.g. less spicy"
                    maxLength={240}
                    style={{ marginTop: 8, minHeight: 40, fontSize: 13.5, paddingVertical: 8 }}
                    accessibilityLabel={`Note for ${line.dishName} ${line.variantName}`}
                  />
                </View>
              );
            })}

            <View style={{ marginTop: 14 }}>
              <Field label="Note for the whole order (optional)" style={{ marginBottom: 10 }}>
                <Input
                  value={orderNote}
                  onChangeText={(value) => {
                    setOrderNote(value.slice(0, 400));
                    clearSubmitError();
                  }}
                  placeholder="e.g. Bring everything together"
                  maxLength={400}
                  multiline
                  style={{ minHeight: 66 }}
                />
              </Field>
            </View>

            {submitError ? <Banner tone="danger" message={submitError} style={{ marginTop: 2 }} /> : null}
          </View>
        )}
      </SheetModal>

      {/* Confirmation sheet */}
      <SheetModal
        visible={Boolean(confirmation)}
        title="Ticket sent to the kitchen"
        subtitle={confirmation ? `${confirmation.tableLabel} · Ticket #${confirmation.orderNumber}` : ''}
        onClose={() => setConfirmation(null)}
        scrollable={false}
        footer={
          <View style={styles.sheetFooterRow}>
            <Button label="Take another order" variant="secondary" onPress={() => setConfirmation(null)} style={{ flex: 1 }} />
            <Button
              label="View tickets"
              variant="primary"
              onPress={() => {
                setConfirmation(null);
                setFilter('ALL');
                setTab('tickets');
              }}
              style={{ flex: 1 }}
            />
          </View>
        }
      >
        {confirmation ? (
          <View>
            <View style={styles.confirmCard}>
              <View style={styles.qtyBox}>
                <Text style={styles.qtyText}>{confirmation.orderNumber}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.confirmTitle}>{confirmation.tableLabel}</Text>
                <Text style={styles.confirmSub}>Ticket #{confirmation.orderNumber} is on the kitchen board now.</Text>
              </View>
            </View>
            <Text style={styles.confirmCopy}>
              You can still change quantities or cancel items on the Tickets tab until the kitchen starts preparing them. Ready dishes show a Mark served button.
            </Text>
          </View>
        ) : null}
      </SheetModal>

      {/* Edit / cancel line sheet */}
      {editTarget && editOrder && editLine ? (
        <EditLineSheet
          key={`${editTarget.orderId}:${editTarget.lineId}`}
          order={editOrder}
          line={editLine}
          onClose={closeEdit}
          onSaveQuantity={(quantity, reason) => saveLineQuantity(editTarget.orderId, editTarget.lineId, quantity, reason)}
          onCancelLine={(reason) => cancelOrderLine(editTarget.orderId, editTarget.lineId, reason)}
          onDone={finishEdit}
          onConflict={handleEditConflict}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  scroll: { paddingHorizontal: 16, paddingTop: 2 },
  tabWrap: { paddingHorizontal: 16, paddingBottom: 10 },
  dateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, gap: 10 },
  dateLabel: { fontSize: 13, fontWeight: '800', color: colors.ink },
  dateMeta: { flex: 1, textAlign: 'right', fontSize: 11.5, color: colors.muted },

  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  chipActive: { backgroundColor: colors.forest, borderColor: colors.forest },
  chipText: { fontSize: 12.5, fontWeight: '700', color: colors.inkSoft },
  chipTextActive: { color: colors.creamOnDark },

  tableGroupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 10 },
  tableBadge: { backgroundColor: colors.forest, borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 5, maxWidth: 200 },
  tableBadgeText: { color: colors.creamOnDark, fontSize: 14, fontWeight: '800' },
  tableGroupMeta: { fontSize: 12, color: colors.muted, fontWeight: '600' },

  ticketCard: { padding: 14 },
  ticketHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  ticketNumber: { fontSize: 14, fontWeight: '800', color: colors.ink },
  ticketMeta: { marginTop: 3, fontSize: 12, color: colors.muted },
  noteBox: {
    marginTop: 10,
    backgroundColor: colors.amberSoft,
    borderWidth: 1,
    borderColor: colors.amberBorder,
    borderRadius: 11,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  noteText: { fontSize: 12.5, fontWeight: '700', color: colors.amberDeep, lineHeight: 18 },
  lineRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 11, gap: 10 },
  lineDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  qtyBox: {
    minWidth: 38,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    marginTop: 1,
  },
  qtyText: { fontSize: 14, fontWeight: '800', color: colors.brandDark },
  lineName: { fontSize: 14.5, fontWeight: '800', color: colors.ink, lineHeight: 20 },
  lineVariantInline: { fontSize: 12.5, fontWeight: '600', color: colors.muted },
  strike: { textDecorationLine: 'line-through', color: colors.muted },
  lineNote: { marginTop: 3, fontSize: 12.5, lineHeight: 18, color: colors.amberDeep, fontWeight: '600' },
  lineMeta: { marginTop: 3, fontSize: 11.5, lineHeight: 16, color: colors.muted },
  lineFooter: { flexDirection: 'row', alignItems: 'center', marginTop: 8, flexWrap: 'wrap' },
  lockedHint: { fontSize: 11.5, color: colors.muted, marginLeft: 8 },

  sheetFooterRow: { flexDirection: 'row', gap: 10 },
  cancelSummary: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  cancelDish: { fontSize: 15.5, fontWeight: '800', color: colors.ink },
  cancelVariant: { fontSize: 12.5, color: colors.muted, marginTop: 2 },
  cancelCopy: { fontSize: 13, lineHeight: 19.5, color: colors.inkSoft },

  editNowRow: { backgroundColor: colors.surface, borderRadius: 13, borderWidth: 1, borderColor: colors.line, padding: 12, marginBottom: 14 },
  editLabel: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.7, textTransform: 'uppercase', color: colors.muted },
  editNowValue: { marginTop: 3, fontSize: 14.5, fontWeight: '800', color: colors.ink, lineHeight: 20 },
  editNote: { marginTop: 6, fontSize: 12.5, lineHeight: 18, color: colors.amberDeep, fontWeight: '600' },
  editQtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.brandSoft,
    borderWidth: 1,
    borderColor: colors.brandBorder,
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  editQtyLabel: { fontSize: 13.5, fontWeight: '800', color: colors.ink },
  editQtyHint: { marginTop: 3, fontSize: 11.5, lineHeight: 16.5, color: colors.inkSoft },

  pickerCard: { padding: 14 },
  stepLabel: { fontSize: 12, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', color: colors.muted, marginBottom: 10 },
  mutedText: { fontSize: 13, lineHeight: 19, color: colors.muted },
  tableChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tableChip: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.line,
  },
  tableChipActive: { backgroundColor: colors.forest, borderColor: colors.forest },
  tableChipText: { fontSize: 13, fontWeight: '700', color: colors.inkSoft },
  tableChipTextActive: { color: colors.creamOnDark },
  pickerHint: { marginTop: 10, fontSize: 12, color: colors.amberDeep, fontWeight: '600' },

  categoryTitle: { fontSize: 17, fontWeight: '800', color: colors.ink, letterSpacing: -0.2, marginBottom: 8 },
  dishCard: { padding: 14 },
  foodDotOuter: {
    width: 15,
    height: 15,
    borderRadius: 3,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 3,
    backgroundColor: colors.surface,
  },
  foodDotInner: { width: 7, height: 7, borderRadius: 4 },
  dishName: { fontSize: 15.5, fontWeight: '800', color: colors.ink, lineHeight: 21 },
  dishDescription: { marginTop: 2, fontSize: 12.5, lineHeight: 18, color: colors.muted },
  dishGoneText: { marginTop: 8, fontSize: 12.5, fontWeight: '700', color: colors.danger },
  variantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  variantRowActive: { borderColor: colors.brandBorder, backgroundColor: colors.brandSoft },
  variantName: { fontSize: 13.5, fontWeight: '700', color: colors.ink },
  variantStock: { marginTop: 1, fontSize: 11.5, color: colors.muted },
  variantGone: { marginTop: 1, fontSize: 11.5, color: colors.danger, fontWeight: '600' },

  cartBarWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  cartBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: colors.forest,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    shadowColor: '#211B18',
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  cartCount: {
    minWidth: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  cartCountText: { color: colors.creamOnDark, fontSize: 15, fontWeight: '800' },
  cartBarTitle: { color: colors.creamOnDark, fontSize: 14, fontWeight: '800' },
  cartBarSub: { color: colors.mistOnDark, fontSize: 12, marginTop: 1 },
  cartBarCta: { backgroundColor: colors.creamOnDark, borderRadius: 11, paddingHorizontal: 12, paddingVertical: 8 },
  cartBarCtaText: { color: colors.forest, fontSize: 12.5, fontWeight: '800' },

  cartLine: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  cartLineName: { fontSize: 14.5, fontWeight: '800', color: colors.ink },
  cartLineVariant: { fontSize: 12.5, color: colors.muted, marginTop: 1 },
  cartLineGone: { fontSize: 12, fontWeight: '700', color: colors.danger, marginTop: 3 },
  sheetFootNote: { marginTop: 9, fontSize: 11.5, lineHeight: 16.5, color: colors.muted, textAlign: 'center' },

  confirmCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.brandSoft,
    borderWidth: 1,
    borderColor: colors.brandBorder,
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  confirmTitle: { fontSize: 15.5, fontWeight: '800', color: colors.ink },
  confirmSub: { fontSize: 12.5, color: colors.inkSoft, marginTop: 2, lineHeight: 17.5 },
  confirmCopy: { fontSize: 13, lineHeight: 19.5, color: colors.inkSoft },
});
