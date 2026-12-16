import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch as RNSwitch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { colors, radius, STATUS_META } from './theme.js';

/* -------------------------------------------------------------------------- */
/*  Pills & badges                                                             */
/* -------------------------------------------------------------------------- */

const PILL_TONES = {
  neutral: { bg: colors.cream, fg: colors.muted },
  brand: { bg: colors.brandSoft, fg: colors.brandDark },
  amber: { bg: colors.amberSoft, fg: colors.amberDeep },
  success: { bg: colors.successSoft, fg: colors.successDark },
  danger: { bg: colors.dangerSoft, fg: colors.dangerDeep },
  info: { bg: colors.infoSoft, fg: colors.info },
  forest: { bg: colors.forest, fg: colors.creamOnDark },
  outline: { bg: 'transparent', fg: colors.inkSoft, border: colors.lineStrong },
};

export function Pill({ label, tone = 'neutral', style }) {
  const meta = PILL_TONES[tone] || PILL_TONES.neutral;
  return (
    <View
      style={[
        styles.pill,
        { backgroundColor: meta.bg },
        meta.border ? { borderWidth: 1, borderColor: meta.border } : null,
        style,
      ]}
    >
      <Text style={[styles.pillText, { color: meta.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function StatusPill({ state, style }) {
  const meta = STATUS_META[state] || STATUS_META.NEW;
  return (
    <View style={[styles.pill, { backgroundColor: meta.bg }, style]}>
      <View style={[styles.pillDot, { backgroundColor: meta.fg }]} />
      <Text style={[styles.pillText, { color: meta.fg }]}>{meta.label}</Text>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*  Layout                                                                     */
/* -------------------------------------------------------------------------- */

export function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ children, style, right }) {
  return (
    <View style={[styles.sectionTitleRow, style]}>
      <Text style={styles.sectionTitle}>{children}</Text>
      {right || null}
    </View>
  );
}

export function Divider({ style }) {
  return <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: colors.line }, style]} />;
}

/* -------------------------------------------------------------------------- */
/*  Buttons                                                                    */
/* -------------------------------------------------------------------------- */

const BUTTON_VARIANTS = {
  primary: { bg: colors.brand, fg: '#FFFFFF', border: colors.brand },
  dark: { bg: colors.forest, fg: colors.creamOnDark, border: colors.forest },
  secondary: { bg: colors.surface, fg: colors.ink, border: colors.lineStrong },
  danger: { bg: colors.dangerSoft, fg: colors.dangerDeep, border: colors.dangerBorder },
  ghost: { bg: 'transparent', fg: colors.brandDark, border: 'transparent' },
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  style,
  compact = false,
}) {
  const meta = BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.primary;
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => [
        styles.button,
        compact ? styles.buttonCompact : size === 'sm' ? styles.buttonSmall : null,
        { backgroundColor: meta.bg, borderColor: meta.border, opacity: inactive ? 0.5 : pressed ? 0.82 : 1 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={meta.fg} style={{ marginRight: 8 }} />
      ) : null}
      <Text style={[styles.buttonText, compact || size === 'sm' ? styles.buttonTextSmall : null, { color: meta.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Chip({ label, active = false, onPress, count, style }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        active ? styles.chipActive : null,
        pressed ? { opacity: 0.8 } : null,
        style,
      ]}
    >
      <Text style={[styles.chipText, active ? styles.chipTextActive : null]} numberOfLines={1}>
        {label}
        {typeof count === 'number' ? ` · ${count}` : ''}
      </Text>
    </Pressable>
  );
}

export function Segmented({ options, value, onChange, style }) {
  return (
    <View style={[styles.segmented, style]}>
      {options.map((option) => {
        const optionValue = typeof option === 'string' ? option : option.value;
        const label = typeof option === 'string' ? option : option.label;
        const active = optionValue === value;
        return (
          <Pressable
            key={optionValue}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onChange?.(optionValue)}
            style={[styles.segmentedItem, active ? styles.segmentedItemActive : null]}
          >
            <Text style={[styles.segmentedText, active ? styles.segmentedTextActive : null]} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*  Form controls                                                              */
/* -------------------------------------------------------------------------- */

export function Field({ label, hint, error, children, style }) {
  return (
    <View style={[{ marginBottom: 14 }, style]}>
      {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}
      {children}
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
      {!error && hint ? <Text style={styles.fieldHint}>{hint}</Text> : null}
    </View>
  );
}

export function Input({ invalid = false, style, multiline = false, ...props }) {
  return (
    <TextInput
      placeholderTextColor="#A3978B"
      multiline={multiline}
      {...props}
      style={[
        styles.input,
        multiline ? styles.inputMultiline : null,
        invalid ? styles.inputInvalid : null,
        style,
      ]}
    />
  );
}

export function Stepper({ value, onChange, min = 0, max = 99, disabled = false, label = 'quantity' }) {
  return (
    <View style={[styles.stepper, disabled ? { opacity: 0.5 } : null]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Decrease ${label}`}
        disabled={disabled || value <= min}
        onPress={() => onChange?.(Math.max(min, value - 1))}
        style={({ pressed }) => [styles.stepperButton, value <= min || disabled ? { opacity: 0.35 } : null, pressed ? { backgroundColor: colors.brandSoft } : null]}
      >
        <Text style={styles.stepperGlyph}>−</Text>
      </Pressable>
      <Text style={styles.stepperValue}>{value}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Increase ${label}`}
        disabled={disabled || value >= max}
        onPress={() => onChange?.(Math.min(max, value + 1))}
        style={({ pressed }) => [styles.stepperButton, value >= max || disabled ? { opacity: 0.35 } : null, pressed ? { backgroundColor: colors.brandSoft } : null]}
      >
        <Text style={styles.stepperGlyph}>+</Text>
      </Pressable>
    </View>
  );
}

export function SwitchRow({ label, description, value, onValueChange, disabled = false }) {
  return (
    <View style={styles.switchRow}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={styles.switchLabel}>{label}</Text>
        {description ? <Text style={styles.switchDescription}>{description}</Text> : null}
      </View>
      <RNSwitch
        accessibilityLabel={label}
        value={Boolean(value)}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: colors.lineStrong, true: colors.brand }}
        thumbColor={Platform.OS === 'android' ? (value ? colors.creamOnDark : '#FFFFFF') : undefined}
      />
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*  Feedback                                                                   */
/* -------------------------------------------------------------------------- */

const BANNER_TONES = {
  info: { bg: colors.infoSoft, border: '#CEDEEA', fg: colors.info },
  amber: { bg: colors.amberSoft, border: colors.amberBorder, fg: colors.amberDeep },
  success: { bg: colors.successSoft, border: colors.successBorder, fg: colors.successDark },
  danger: { bg: colors.dangerSoft, border: colors.dangerBorder, fg: colors.dangerDeep },
  neutral: { bg: colors.cream, border: colors.line, fg: colors.inkSoft },
};

export function Banner({ tone = 'info', title, children, message, onDismiss, style, action }) {
  const meta = BANNER_TONES[tone] || BANNER_TONES.neutral;
  const body = children || message;
  return (
    <View
      accessibilityRole={tone === 'danger' ? 'alert' : undefined}
      style={[styles.banner, { backgroundColor: meta.bg, borderColor: meta.border }, style]}
    >
      <View style={{ flex: 1 }}>
        {title ? <Text style={[styles.bannerTitle, { color: meta.fg }]}>{title}</Text> : null}
        {body ? <Text style={[styles.bannerText, { color: meta.fg }]}>{body}</Text> : null}
      </View>
      {action ? <View style={{ marginLeft: 10 }}>{action}</View> : null}
      {onDismiss ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss message" onPress={onDismiss} hitSlop={8} style={{ marginLeft: 10, padding: 2 }}>
          <Text style={[styles.bannerDismiss, { color: meta.fg }]}>×</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function LoadingBlock({ label = 'Loading…' }) {
  return (
    <View style={styles.centerBlock}>
      <ActivityIndicator color={colors.brand} />
      <Text style={styles.centerBlockText}>{label}</Text>
    </View>
  );
}

export function EmptyBlock({ title, message, actionLabel, onAction }) {
  return (
    <View style={styles.emptyBlock}>
      <View style={styles.emptyMark}>
        <Text style={styles.emptyMarkText}>✓</Text>
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      {message ? <Text style={styles.emptyMessage}>{message}</Text> : null}
      {actionLabel && onAction ? <Button label={actionLabel} variant="secondary" size="sm" onPress={onAction} style={{ marginTop: 14 }} /> : null}
    </View>
  );
}

export function StockBar({ prepared, reserved, remaining }) {
  const total = Math.max(prepared, reserved + remaining, 1);
  const reservedPct = Math.min(100, (Math.max(0, reserved) / total) * 100);
  const remainingPct = Math.min(100 - reservedPct, (Math.max(0, remaining) / total) * 100);
  return (
    <View style={styles.stockBar} accessibilityLabel={`${reserved} reserved, ${remaining} remaining of ${prepared} prepared`}>
      <View style={{ width: `${reservedPct}%`, height: '100%', backgroundColor: colors.brand }} />
      <View style={{ width: `${remainingPct}%`, height: '100%', backgroundColor: colors.amber }} />
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*  Bottom sheet                                                               */
/* -------------------------------------------------------------------------- */

export function SheetModal({ visible, title, subtitle, onClose, children, footer, scrollable = true }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.sheetRoot} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.sheetBackdrop} onPress={onClose} accessibilityLabel="Close" />
        <View style={styles.sheetPanel}>
          <View style={styles.sheetHeader}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.sheetTitle} numberOfLines={2}>
                {title}
              </Text>
              {subtitle ? <Text style={styles.sheetSubtitle}>{subtitle}</Text> : null}
            </View>
            {onClose ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={8} style={styles.sheetClose}>
                <Text style={styles.sheetCloseText}>×</Text>
              </Pressable>
            ) : null}
          </View>
          {scrollable ? (
            <ScrollView
              style={{ flexGrow: 0 }}
              contentContainerStyle={styles.sheetBody}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {children}
            </ScrollView>
          ) : (
            <View style={styles.sheetBody}>{children}</View>
          )}
          {footer ? <View style={styles.sheetFooter}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
    alignSelf: 'flex-start',
  },
  pillText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
  pillDot: { width: 6, height: 6, borderRadius: 3, marginRight: 5 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 16,
  },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  sectionTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase', color: colors.muted },
  button: {
    minHeight: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonSmall: { minHeight: 44, paddingHorizontal: 14, borderRadius: 12 },
  buttonCompact: { minHeight: 36, paddingHorizontal: 10, borderRadius: 10 },
  buttonText: { fontSize: 15, fontWeight: '700' },
  buttonTextSmall: { fontSize: 13 },
  chip: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    marginRight: 8,
  },
  chipActive: { backgroundColor: colors.forest, borderColor: colors.forest },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.inkSoft },
  chipTextActive: { color: colors.creamOnDark },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.cream,
    borderRadius: radius.md,
    padding: 3,
  },
  segmentedItem: { flex: 1, minHeight: 42, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  segmentedItemActive: { backgroundColor: colors.surface, shadowColor: '#211B18', shadowOpacity: 0.1, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segmentedText: { fontSize: 13.5, fontWeight: '600', color: colors.muted },
  segmentedTextActive: { color: colors.ink, fontWeight: '800' },
  fieldLabel: { fontSize: 12.5, fontWeight: '700', color: colors.ink, marginBottom: 6 },
  fieldHint: { fontSize: 12, color: colors.muted, marginTop: 5, lineHeight: 17 },
  fieldError: { fontSize: 12.5, color: colors.danger, fontWeight: '600', marginTop: 5, lineHeight: 17 },
  input: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.ink,
  },
  inputMultiline: { minHeight: 74, textAlignVertical: 'top' },
  inputInvalid: { borderColor: colors.danger },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    backgroundColor: colors.surface,
    padding: 3,
  },
  stepperButton: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  stepperGlyph: { fontSize: 19, fontWeight: '700', color: colors.brandDark, lineHeight: 22 },
  stepperValue: { minWidth: 28, textAlign: 'center', fontSize: 14.5, fontWeight: '800', color: colors.ink },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 },
  switchLabel: { fontSize: 14, fontWeight: '700', color: colors.ink },
  switchDescription: { fontSize: 12, color: colors.muted, marginTop: 2, lineHeight: 17 },
  banner: { flexDirection: 'row', alignItems: 'flex-start', borderRadius: radius.md, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  bannerTitle: { fontSize: 13, fontWeight: '800', marginBottom: 2 },
  bannerText: { fontSize: 12.5, lineHeight: 18 },
  bannerDismiss: { fontSize: 20, fontWeight: '700', lineHeight: 22 },
  centerBlock: { alignItems: 'center', justifyContent: 'center', paddingVertical: 48 },
  centerBlockText: { marginTop: 10, fontSize: 13, color: colors.muted },
  emptyBlock: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    borderStyle: 'dashed',
    paddingHorizontal: 22,
    paddingVertical: 34,
  },
  emptyMark: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.amberSoft, alignItems: 'center', justifyContent: 'center' },
  emptyMarkText: { fontSize: 20, fontWeight: '800', color: colors.brandDark },
  emptyTitle: { marginTop: 12, fontSize: 16, fontWeight: '800', color: colors.ink, textAlign: 'center' },
  emptyMessage: { marginTop: 5, fontSize: 13, lineHeight: 19, color: colors.muted, textAlign: 'center', maxWidth: 290 },
  stockBar: { height: 8, borderRadius: 4, backgroundColor: '#EFE6D8', overflow: 'hidden', flexDirection: 'row' },
  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(33, 27, 24, 0.55)' },
  sheetPanel: {
    backgroundColor: colors.surfaceMuted,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    maxHeight: '90%',
    paddingBottom: Platform.OS === 'ios' ? 24 : 12,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    backgroundColor: colors.surface,
  },
  sheetTitle: { fontSize: 19, fontWeight: '800', color: colors.ink, letterSpacing: -0.2 },
  sheetSubtitle: { fontSize: 12.5, color: colors.muted, marginTop: 3 },
  sheetClose: { width: 34, height: 34, borderRadius: 11, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', marginLeft: 10, backgroundColor: colors.surface },
  sheetCloseText: { fontSize: 20, fontWeight: '600', color: colors.muted, lineHeight: 22 },
  sheetBody: { paddingHorizontal: 20, paddingVertical: 16 },
  sheetFooter: { paddingHorizontal: 20, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, backgroundColor: colors.surface },
});
