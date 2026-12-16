import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius } from './theme.js';

const STATUS_COPY = {
  live: { label: 'Live', tone: 'success' },
  polling: { label: 'Auto-refresh 6s', tone: 'amber' },
  connecting: { label: 'Connecting…', tone: 'neutral' },
  reconnecting: { label: 'Reconnecting…', tone: 'amber' },
};

const STATUS_STYLES = {
  brand: { bg: colors.brandSoft, fg: colors.brandDark },
  success: { bg: colors.successSoft, fg: colors.successDark },
  amber: { bg: colors.amberSoft, fg: colors.amberDeep },
  neutral: { bg: colors.cream, fg: colors.muted },
};

export function StaffHeader({
  eyebrow,
  title,
  name,
  employeeCode,
  status = 'connecting',
  voiceEnabled,
  onToggleVoice,
  onSignOut,
}) {
  const insets = useSafeAreaInsets();
  const statusMeta = STATUS_COPY[status] || STATUS_COPY.connecting;
  const statusStyle = STATUS_STYLES[statusMeta.tone];

  return (
    <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
      <View style={styles.topRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.eyebrow}>{eyebrow}</Text>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
        </View>
        <View style={styles.headerActions}>
          {onToggleVoice ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={voiceEnabled ? 'Mute Hindi announcements' : 'Unmute Hindi announcements'}
              accessibilityState={{ selected: Boolean(voiceEnabled) }}
              onPress={onToggleVoice}
              style={[styles.headerChip, voiceEnabled ? styles.voiceChipOn : null]}
            >
              <Text style={[styles.headerChipText, voiceEnabled ? { color: colors.amberDeep } : null]} numberOfLines={1}>
                {voiceEnabled ? 'Voice on' : 'Voice off'}
              </Text>
            </Pressable>
          ) : null}
          {onSignOut ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Sign out" onPress={onSignOut} style={styles.headerChip}>
              <Text style={styles.headerChipText}>Sign out</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <View style={styles.metaRow}>
        <Text style={styles.metaText} numberOfLines={1}>
          {name}
          {employeeCode ? ` · ${employeeCode}` : ''}
        </Text>
        <View style={[styles.statusPill, { backgroundColor: statusStyle.bg }]}>
          <View style={[styles.statusDot, { backgroundColor: statusStyle.fg }]} />
          <Text style={[styles.statusText, { color: statusStyle.fg }]} numberOfLines={1}>
            {statusMeta.label}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: colors.canvas,
  },
  topRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  eyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase', color: colors.muted },
  title: { fontSize: 26, fontWeight: '800', color: colors.ink, letterSpacing: -0.5, marginTop: 2 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 4 },
  headerChip: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceChipOn: { backgroundColor: colors.amberSoft, borderColor: colors.amberBorder },
  headerChipText: { fontSize: 12, fontWeight: '700', color: colors.inkSoft },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, gap: 10 },
  metaText: { flex: 1, fontSize: 12.5, color: colors.muted },
  statusPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.pill },
  statusDot: { width: 6, height: 6, borderRadius: 3, marginRight: 5 },
  statusText: { fontSize: 11, fontWeight: '700' },
});
