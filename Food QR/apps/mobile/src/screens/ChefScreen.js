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
  SheetModal,
  StatusPill,
  StockBar,
  SwitchRow,
} from '../components.js';
import { StaffHeader } from '../StaffHeader.js';
import { useRealtimeFeed } from '../realtime.js';
import { createSpeechAnnouncer } from '../speech.js';
import { loadVoicePref, saveVoicePref } from '../storage.js';
import {
  colors,
  formatDateLabel,
  formatQuantity,
  formatTime,
  radius,
  SOURCE_LABELS,
  statusOf,
} from '../theme.js';

const FILTERS = [
  { value: 'ALL', label: 'All' },
  { value: 'NEW', label: 'New' },
  { value: 'PREPARING', label: 'Preparing' },
  { value: 'READY', label: 'Ready' },
  { value: 'SERVED', label: 'Served' },
];

const STATE_ORDER = { NEW: 0, PREPARING: 1, READY: 2, SERVED: 3 };

function ticketPriority(order) {
  const status = order.kitchenStatus || statusOf(order.lines);
  return STATE_ORDER[status] ?? 4;
}

function variantLine(variant) {
  if (variant.active === false) return `${variant.name} — not on the menu`;
  if (variant.availableQuantity === null || variant.availableQuantity === undefined) {
    return `${variant.name} — not stock-tracked`;
  }
  if (!variant.available) return `${variant.name} — sold out`;
  return `${variant.name} — ${formatQuantity(variant.availableQuantity)} left`;
}

/* -------------------------------------------------------------------------- */
/*  Adjust preparation sheet                                                   */
/* -------------------------------------------------------------------------- */

function AdjustSheet({ item, token, onClose, onSaved, onUnauthorized, onStale }) {
  const [quantityText, setQuantityText] = useState(String(item.preparedQuantity ?? 0));
  const [outOfStock, setOutOfStock] = useState(Boolean(item.manualOutOfStock));
  const [reason, setReason] = useState(item.outOfStockReason || '');
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState('');

  const reserved = item.reservedQuantity ?? 0;
  const standard = item.standardDailyPreparedQuantity ?? 0;
  const unit = item.stockUnit || '';

  const trimmed = quantityText.trim();
  const isInteger = /^\d+$/.test(trimmed);
  const quantity = isInteger ? Number.parseInt(trimmed, 10) : Number.NaN;
  const fieldError = !isInteger
    ? `Enter a whole number of ${unit}.`
    : quantity > 10_000_000
      ? 'That quantity is too large.'
      : quantity < reserved
        ? `${formatQuantity(reserved, unit)} is already reserved by accepted orders. Today’s preparation cannot go lower.`
        : '';

  const preparedChanged = isInteger && !fieldError && quantity !== item.preparedQuantity;
  const outChanged = outOfStock !== Boolean(item.manualOutOfStock);
  const dirty = preparedChanged || outChanged;
  const canSave = dirty && !fieldError && !saving;

  const save = async () => {
    if (!canSave) return;
    const body = {};
    if (preparedChanged) body.preparedQuantity = quantity;
    if (outChanged) {
      body.manualOutOfStock = outOfStock;
      if (outOfStock && reason.trim()) body.reason = reason.trim();
    }
    setSaving(true);
    setServerError('');
    try {
      const result = await apiRequest(`/daily-preparation/${item.menuItemId}`, {
        method: 'PATCH',
        body,
        token,
      });
      if (result?.item) onSaved(result.item, Boolean(result.changed));
    } catch (failure) {
      if (isSessionError(failure)) {
        onUnauthorized?.();
        return;
      }
      const code = failure?.code;
      if (code === 'PREPARED_BELOW_RESERVED' || code === 'CONCURRENT_UPDATE' || code === 'PREPARATION_NOT_FOUND') {
        setServerError(`${errorMessage(failure)} The board was refreshed so you can check the latest numbers.`);
        onStale?.();
      } else {
        setServerError(errorMessage(failure));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <SheetModal
      visible
      title={item.name}
      subtitle={`${formatQuantity(item.preparedQuantity, unit)} prepared · ${formatQuantity(reserved, unit)} reserved · standard ${formatQuantity(standard, unit)}`}
      onClose={saving ? undefined : onClose}
      footer={
        <View style={styles.sheetFooterRow}>
          <Button label="Close" variant="secondary" onPress={onClose} disabled={saving} style={{ flex: 1 }} />
          <Button
            label={saving ? 'Saving…' : 'Save changes'}
            variant="primary"
            onPress={save}
            loading={saving}
            disabled={!canSave}
            style={{ flex: 1.4 }}
          />
        </View>
      }
    >
      <View style={{ marginBottom: 14 }}>
        <StockBar prepared={item.preparedQuantity} reserved={reserved} remaining={item.remainingQuantity} />
        <View style={styles.legendRow}>
          <Text style={styles.legendText}>Reserved {formatQuantity(reserved, unit)}</Text>
          <Text style={styles.legendText}>Remaining {formatQuantity(item.remainingQuantity, unit)}</Text>
        </View>
      </View>

      <Field
        label={`Prepared quantity today (${unit})`}
        hint={`Standard for this dish is ${formatQuantity(standard, unit)}. Changes apply to today only.`}
        error={fieldError}
      >
        <Input
          value={quantityText}
          onChangeText={(value) => {
            setQuantityText(value.replace(/[^\d]/g, '').slice(0, 8));
            setServerError('');
          }}
          keyboardType="number-pad"
          maxLength={8}
          invalid={Boolean(fieldError)}
          editable={!saving}
          placeholder={String(standard)}
          accessibilityLabel={`Prepared quantity of ${item.name} in ${unit}`}
        />
      </Field>

      <View style={{ flexDirection: 'row', gap: 8, marginTop: -4, marginBottom: 14 }}>
        <Button
          label={`Use standard (${formatQuantity(standard)})`}
          variant="secondary"
          size="sm"
          disabled={saving || quantityText === String(standard)}
          onPress={() => {
            setQuantityText(String(standard));
            setServerError('');
          }}
        />
        <Button
          label={`Use reserved (${formatQuantity(reserved)})`}
          variant="secondary"
          size="sm"
          disabled={saving || quantityText === String(reserved)}
          onPress={() => {
            setQuantityText(String(reserved));
            setServerError('');
          }}
        />
      </View>

      <Card style={{ padding: 14, marginBottom: 14 }}>
        <SwitchRow
          label="Out of stock for today"
          description="Hides this dish from the QR menu and stops new orders until it is switched back on."
          value={outOfStock}
          onValueChange={(value) => {
            setOutOfStock(value);
            setServerError('');
          }}
          disabled={saving}
        />
        {outOfStock ? (
          <View style={{ marginTop: 12 }}>
            <Field label="Reason (optional)" style={{ marginBottom: 0 }}>
              <Input
                value={reason}
                onChangeText={(value) => setReason(value.slice(0, 240))}
                placeholder="e.g. Paneer ran out"
                maxLength={240}
                editable={!saving}
              />
            </Field>
          </View>
        ) : null}
      </Card>

      {serverError ? <Banner tone="danger" message={serverError} style={{ marginBottom: 4 }} /> : null}
    </SheetModal>
  );
}

/* -------------------------------------------------------------------------- */
/*  Screen                                                                     */
/* -------------------------------------------------------------------------- */

export function ChefScreen({ session, onSignOut, onUnauthorized }) {
  const token = session?.token || '';
  const staff = session?.staff || {};
  const insets = useSafeAreaInsets();

  const [orders, setOrders] = useState([]);
  const [businessDate, setBusinessDate] = useState('');
  const [prepItems, setPrepItems] = useState([]);
  const [allowStockControl, setAllowStockControl] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [busyLine, setBusyLine] = useState('');
  const [busyPrep, setBusyPrep] = useState('');
  const [adjustItemId, setAdjustItemId] = useState('');
  const [voiceEnabled, setVoiceEnabled] = useState(true);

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

  const fetchPrep = useCallback(async () => {
    try {
      const data = await apiRequest('/daily-preparation', { token });
      setPrepItems(data?.items || []);
      setAllowStockControl(data?.allowChefStockControl !== false);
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
      const [orderResult, prepResult] = await Promise.all([fetchOrders(), fetchPrep()]);
      const firstError = orderResult.error || prepResult.error;
      setLoadError(firstError ? errorMessage(firstError) : '');
      setLoading(false);
      if (manual) setRefreshing(false);
    },
    [fetchOrders, fetchPrep],
  );

  useEffect(() => {
    syncAll();
  }, [syncAll]);

  const refreshTicket = useCallback(
    ({ manual = false } = {}) => {
      if (manual) {
        setRefreshing(true);
        setActionError('');
      }
      Promise.all([fetchOrders(), fetchPrep()]).then(([orderResult, prepResult]) => {
        const firstError = orderResult.error || prepResult.error;
        setLoadError(firstError ? errorMessage(firstError) : '');
        if (manual) setRefreshing(false);
      });
    },
    [fetchOrders, fetchPrep],
  );

  const handleEvent = useCallback(
    (event) => {
      const type = String(event?.type || '');
      if (type.startsWith('order:')) fetchOrders();
      else if (type.startsWith('daily-preparation:') || type.startsWith('dish:')) fetchPrep();
      announcer.announce(event, { enabled: voiceRef.current, rate: 0.92, volume: 1 });
    },
    [fetchOrders, fetchPrep, announcer],
  );

  const pollTick = useCallback(() => {
    fetchOrders();
    fetchPrep();
  }, [fetchOrders, fetchPrep]);

  const realtimeStatus = useRealtimeFeed({
    token,
    enabled: Boolean(token),
    onEvent: handleEvent,
    onRefresh: pollTick,
  });

  const adjustItem = useMemo(
    () => prepItems.find((item) => item.menuItemId === adjustItemId) || null,
    [prepItems, adjustItemId],
  );

  // If the adjusted dish disappears after a refresh, close the sheet.
  useEffect(() => {
    if (adjustItemId && !adjustItem) setAdjustItemId('');
  }, [adjustItemId, adjustItem]);

  const counts = useMemo(() => {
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

  const visibleOrders = useMemo(() => {
    const filtered = orders.filter((order) => {
      const active = (order.lines || []).filter((line) => line.state !== 'CANCELLED');
      if (!active.length) return false;
      if (filter === 'ALL') return true;
      return active.some((line) => line.state === filter);
    });
    return filtered.sort((a, b) => {
      const priority = ticketPriority(a) - ticketPriority(b);
      if (priority !== 0) return priority;
      const timeA = new Date(a.createdAt).getTime();
      const timeB = new Date(b.createdAt).getTime();
      return ticketPriority(a) === STATE_ORDER.SERVED ? timeB - timeA : timeA - timeB;
    });
  }, [orders, filter]);

  const advanceLine = useCallback(
    async (order, line, nextState) => {
      if (busyLine) return;
      const key = `${order.id}:${line.id}`;
      setBusyLine(key);
      setActionError('');
      setNotice('');
      try {
        const data = await apiRequest(`/orders/${order.id}/items/${line.id}/status`, {
          method: 'PATCH',
          body: { state: nextState },
          token,
        });
        if (data?.order) {
          setOrders((old) => old.map((entry) => (entry.id === data.order.id ? data.order : entry)));
        }
        if (nextState === 'READY') {
          setNotice(`${line.name} for ${order.tableLabel} is ready. The waiter has been notified.`);
        }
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

  const quickToggleOutOfStock = useCallback(
    async (item) => {
      if (busyPrep) return;
      setBusyPrep(item.menuItemId);
      setActionError('');
      setNotice('');
      try {
        const data = await apiRequest(`/daily-preparation/${item.menuItemId}`, {
          method: 'PATCH',
          body: { manualOutOfStock: !item.manualOutOfStock },
          token,
        });
        if (data?.item) {
          setPrepItems((old) => old.map((entry) => (entry.menuItemId === data.item.menuItemId ? data.item : entry)));
          setNotice(
            data.item.manualOutOfStock
              ? `${data.item.name} is marked out of stock for today.`
              : `${data.item.name} is available again today.`,
          );
        }
      } catch (failure) {
        if (isSessionError(failure)) {
          onUnauthorized?.();
          return;
        }
        setActionError(errorMessage(failure));
        fetchPrep();
      } finally {
        setBusyPrep('');
      }
    },
    [busyPrep, token, onUnauthorized, fetchPrep],
  );

  const handleAdjustSaved = useCallback((savedItem, changed) => {
    setPrepItems((old) => old.map((entry) => (entry.menuItemId === savedItem.menuItemId ? savedItem : entry)));
    setAdjustItemId('');
    if (changed) {
      setNotice(
        savedItem.manualOutOfStock
          ? `${savedItem.name} is marked out of stock for today.`
          : `${savedItem.name} updated — ${formatQuantity(savedItem.preparedQuantity, savedItem.stockUnit)} prepared, ${formatQuantity(savedItem.remainingQuantity, savedItem.stockUnit)} remaining.`,
      );
    }
  }, []);

  const header = (
    <StaffHeader
      eyebrow="Kitchen"
      title="Live kitchen"
      name={staff.name || 'Chef'}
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
        <LoadingBlock label="Loading today’s kitchen board…" />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {header}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 34 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => refreshTicket({ manual: true })}
            tintColor={colors.brand}
            colors={[colors.brand]}
          />
        }
      >
        <View style={styles.dateRow}>
          <Text style={styles.dateLabel}>{businessDate ? formatDateLabel(businessDate) : 'Today'}</Text>
          <Text style={styles.dateMeta}>Kitchen states only · no prices or payments</Text>
        </View>

        {notice ? (
          <Banner tone="success" message={notice} onDismiss={() => setNotice('')} style={{ marginBottom: 10 }} />
        ) : null}
        {actionError ? (
          <Banner tone="danger" title="Couldn’t update" message={actionError} onDismiss={() => setActionError('')} style={{ marginBottom: 10 }} />
        ) : null}
        {loadError ? (
          <Banner
            tone="amber"
            title="Some data may be out of date"
            message={loadError}
            onDismiss={() => setLoadError('')}
            style={{ marginBottom: 10 }}
            action={<Button label="Retry" variant="secondary" size="sm" onPress={() => refreshTicket()} />}
          />
        ) : null}

        {/* Filter chips */}
        <View style={styles.chipWrap}>
          {FILTERS.map((entry) => {
            const active = entry.value === filter;
            return (
              <Pressable
                key={entry.value}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Show ${entry.label.toLowerCase()} tickets`}
                onPress={() => setFilter(entry.value)}
                style={[styles.chip, active ? styles.chipActive : null]}
              >
                <Text style={[styles.chipText, active ? styles.chipTextActive : null]}>
                  {entry.label} · {counts[entry.value] ?? 0}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Live tickets */}
        <SectionTitle
          right={<Text style={styles.sectionMeta}>{visibleOrders.length === 1 ? '1 ticket' : `${visibleOrders.length} tickets`}</Text>}
        >
          Live tickets
        </SectionTitle>

        {visibleOrders.length === 0 ? (
          <EmptyBlock
            title={filter === 'ALL' ? 'No live tickets right now' : `No ${filter.toLowerCase()} tickets`}
            message={
              filter === 'ALL'
                ? 'New orders from table QR codes, waiters and reception will appear here the moment they are placed.'
                : 'Try another view — new tickets arrive here automatically.'
            }
            actionLabel={filter === 'ALL' ? undefined : 'Show all tickets'}
            onAction={filter === 'ALL' ? undefined : () => setFilter('ALL')}
          />
        ) : (
          <View style={{ gap: 12 }}>
            {visibleOrders.map((order) => {
              const orderStatus = order.kitchenStatus || statusOf(order.lines);
              return (
                <Card key={order.id} style={styles.ticketCard}>
                  <View style={styles.ticketHead}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <View style={styles.tableBadge}>
                          <Text style={styles.tableBadgeText} numberOfLines={1}>
                            {order.tableLabel}
                          </Text>
                        </View>
                        <Text style={styles.ticketNumber}>#{order.orderNumber}</Text>
                      </View>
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
                      const nextState = line.state === 'NEW' ? 'PREPARING' : line.state === 'PREPARING' ? 'READY' : '';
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
                              {line.variantName ? (
                                <Text style={styles.lineVariantInline}> · {line.variantName}</Text>
                              ) : null}
                            </Text>
                            {line.note ? <Text style={styles.lineNote}>“{line.note}”</Text> : null}
                            {line.cancellation ? (
                              <Text style={styles.lineMeta}>
                                Cancelled by {line.cancellation.byName || 'staff'}
                                {line.cancellation.reason ? ` · ${line.cancellation.reason}` : ''}
                              </Text>
                            ) : null}
                            <View style={styles.lineFooter}>
                              <StatusPill state={line.state} />
                              {nextState ? (
                                <Button
                                  label={line.state === 'NEW' ? 'Start preparing' : 'Mark ready'}
                                  variant={line.state === 'NEW' ? 'dark' : 'primary'}
                                  size="sm"
                                  loading={busy}
                                  disabled={Boolean(busyLine) && !busy}
                                  onPress={() => advanceLine(order, line, nextState)}
                                  style={{ marginLeft: 8 }}
                                />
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
        )}

        {/* Today's preparation */}
        <SectionTitle
          style={{ marginTop: 26 }}
          right={
            <Text style={styles.sectionMeta}>
              {prepItems.length === 1 ? '1 dish' : `${prepItems.length} dishes`}
            </Text>
          }
        >
          Today’s preparation
        </SectionTitle>

        {!allowStockControl ? (
          <Banner
            tone="info"
            message="Chef prep controls are turned off by the owner. You can see today’s quantities here, but only the owner can adjust them."
            style={{ marginBottom: 10 }}
          />
        ) : (
          <Text style={styles.prepHelp}>
            Adjust prepared quantities or pause a dish for today. Quantities can never drop below what orders have already reserved.
          </Text>
        )}

        {prepItems.length === 0 ? (
          <EmptyBlock title="No dishes on the menu yet" message="Ask the owner to add dishes and daily preparation quantities." />
        ) : (
          <View style={{ gap: 10 }}>
            {prepItems.map((item) => {
              const paused = busyPrep === item.menuItemId;
              return (
                <Card key={item.menuItemId} style={styles.prepCard}>
                  <View style={styles.prepHead}>
                    <Text style={styles.prepName} numberOfLines={2}>
                      {item.name}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 6, flexShrink: 0 }}>
                      {item.isOverridden ? <Pill label="Custom" tone="amber" /> : null}
                      {item.manualOutOfStock ? (
                        <Pill label="Out of stock" tone="danger" />
                      ) : !item.dishAvailable ? (
                        <Pill label="Sold out" tone="danger" />
                      ) : (
                        <Pill label="Available" tone="success" />
                      )}
                    </View>
                  </View>

                  <View style={styles.prepStatsRow}>
                    <View style={styles.prepStat}>
                      <Text style={styles.prepStatLabel}>Prepared</Text>
                      <Text style={styles.prepStatValue}>{formatQuantity(item.preparedQuantity)}</Text>
                      <Text style={styles.prepStatUnit}>{item.stockUnit}</Text>
                    </View>
                    <View style={styles.prepStat}>
                      <Text style={styles.prepStatLabel}>Reserved</Text>
                      <Text style={styles.prepStatValue}>{formatQuantity(item.reservedQuantity)}</Text>
                      <Text style={styles.prepStatUnit}>{item.stockUnit}</Text>
                    </View>
                    <View style={styles.prepStat}>
                      <Text style={styles.prepStatLabel}>Remaining</Text>
                      <Text style={[styles.prepStatValue, { color: item.remainingQuantity <= 0 || item.manualOutOfStock ? colors.danger : colors.amberDeep }]}>
                        {formatQuantity(item.remainingQuantity)}
                      </Text>
                      <Text style={styles.prepStatUnit}>{item.stockUnit}</Text>
                    </View>
                  </View>

                  <StockBar prepared={item.preparedQuantity} reserved={item.reservedQuantity} remaining={item.remainingQuantity} />

                  <Text style={styles.prepStandard}>
                    Standard daily prep {formatQuantity(item.standardDailyPreparedQuantity, item.stockUnit)}
                    {item.outOfStockReason ? ` · Reason: ${item.outOfStockReason}` : ''}
                  </Text>

                  <View style={styles.variantList}>
                    {(item.variants || []).map((variant) => (
                      <Text key={variant.id} style={styles.variantLine} numberOfLines={2}>
                        {variantLine(variant)}
                      </Text>
                    ))}
                  </View>

                  {allowStockControl ? (
                    <View style={styles.prepActions}>
                      <Button
                        label="Adjust"
                        variant="secondary"
                        size="sm"
                        onPress={() => setAdjustItemId(item.menuItemId)}
                        disabled={Boolean(busyPrep)}
                      />
                      <Button
                        label={item.manualOutOfStock ? 'Resume today' : 'Pause today'}
                        variant={item.manualOutOfStock ? 'primary' : 'danger'}
                        size="sm"
                        loading={paused}
                        disabled={Boolean(busyPrep) && !paused}
                        onPress={() => quickToggleOutOfStock(item)}
                      />
                    </View>
                  ) : null}
                </Card>
              );
            })}
          </View>
        )}
      </ScrollView>

      {adjustItem ? (
        <AdjustSheet
          key={adjustItem.menuItemId}
          item={adjustItem}
          token={token}
          onClose={() => setAdjustItemId('')}
          onSaved={handleAdjustSaved}
          onUnauthorized={onUnauthorized}
          onStale={fetchPrep}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  scroll: { paddingHorizontal: 16, paddingTop: 2 },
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
  sectionMeta: { fontSize: 12, color: colors.muted, fontWeight: '600' },
  ticketCard: { padding: 14 },
  ticketHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  tableBadge: { backgroundColor: colors.forest, borderRadius: radius.sm, paddingHorizontal: 9, paddingVertical: 4, maxWidth: 180 },
  tableBadgeText: { color: colors.creamOnDark, fontSize: 13, fontWeight: '800' },
  ticketNumber: { fontSize: 12.5, fontWeight: '700', color: colors.muted },
  ticketMeta: { marginTop: 4, fontSize: 12, color: colors.muted },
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
  prepHelp: { fontSize: 12.5, lineHeight: 18, color: colors.muted, marginBottom: 10 },
  prepCard: { padding: 14 },
  prepHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  prepName: { flex: 1, fontSize: 15.5, fontWeight: '800', color: colors.ink, lineHeight: 21 },
  prepStatsRow: { flexDirection: 'row', gap: 8, marginTop: 12, marginBottom: 10 },
  prepStat: { flex: 1, backgroundColor: colors.surfaceMuted, borderRadius: 12, borderWidth: 1, borderColor: colors.line, paddingVertical: 8, paddingHorizontal: 8 },
  prepStatLabel: { fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6, color: colors.muted },
  prepStatValue: { marginTop: 2, fontSize: 19, fontWeight: '800', color: colors.ink },
  prepStatUnit: { fontSize: 11, color: colors.muted },
  prepStandard: { marginTop: 8, fontSize: 12, color: colors.muted, lineHeight: 17 },
  variantList: { marginTop: 8, gap: 3 },
  variantLine: { fontSize: 12.5, color: colors.inkSoft, lineHeight: 18 },
  prepActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  sheetFooterRow: { flexDirection: 'row', gap: 10 },
  legendRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  legendText: { fontSize: 11.5, color: colors.muted, fontWeight: '600' },
});
