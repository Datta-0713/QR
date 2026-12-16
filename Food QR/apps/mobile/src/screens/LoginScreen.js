import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { API_BASE_URL, apiRequest, errorMessage } from '../api.js';
import { Banner, Button, Field, Input } from '../components.js';
import { colors, radius } from '../theme.js';

const ROLES = [
  { value: 'WAITER', title: 'Waiter', hint: 'Floor · take orders, edit, serve', mark: 'W' },
  { value: 'CHEF', title: 'Chef', hint: 'Kitchen · cook tickets, prep', mark: 'C' },
];

export function LoginScreen({ initialNotice = '', onSignedIn }) {
  const insets = useSafeAreaInsets();
  const [role, setRole] = useState('WAITER');
  const [employeeCode, setEmployeeCode] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [networkHint, setNetworkHint] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState(initialNotice);

  const selectedRole = ROLES.find((entry) => entry.value === role) || ROLES[0];

  const submit = async () => {
    if (submitting) return;
    setNotice('');
    const code = employeeCode.trim().toUpperCase();
    if (code.length < 2) {
      setError('Enter your employee code.');
      setNetworkHint(false);
      return;
    }
    if (!/^\d{6}$/.test(pin)) {
      setError('Enter your 6-digit PIN.');
      setNetworkHint(false);
      return;
    }
    setSubmitting(true);
    setError('');
    setNetworkHint(false);
    try {
      const data = await apiRequest('/auth/employee/login', {
        method: 'POST',
        body: { employeeCode: code, pin, role },
      });
      if (!data?.token || !data?.staff?.role) {
        setError('The server sent an unexpected response. Please try again.');
        return;
      }
      await onSignedIn({ token: data.token, staff: data.staff });
    } catch (failure) {
      if (failure?.status === 401) {
        setError('That employee code, PIN and role don’t match. Check all three and try again.');
        setPin('');
      } else if (failure?.code === 'NETWORK_ERROR') {
        setError(failure.message);
        setNetworkHint(true);
      } else {
        setError(errorMessage(failure));
        if (failure?.code === 'ACCOUNT_LOCKED' || failure?.code === 'ACCOUNT_DISABLED') setPin('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <View style={[styles.hero, { paddingTop: insets.top + 30 }]}>
          <View style={styles.brandRow}>
            <View style={styles.brandMark}>
              <View style={styles.brandLeaf} />
            </View>
            <View>
              <Text style={styles.brandName}>Food QR</Text>
              <Text style={styles.brandTag}>EMPLOYEE APP</Text>
            </View>
          </View>
          <Text style={styles.heroTitle}>Your shift,{'\n'}in one place.</Text>
          <Text style={styles.heroCopy}>
            Sign in with your employee code and 6-digit PIN. The kitchen and floor stay in sync — no prices, no payments on this app.
          </Text>
        </View>

        <View style={styles.sheet}>
          {notice ? (
            <Banner tone="info" message={notice} onDismiss={() => setNotice('')} style={{ marginBottom: 14 }} />
          ) : null}

          <Text style={styles.label}>I’m working as</Text>
          <View style={styles.roleRow}>
            {ROLES.map((entry) => {
              const active = entry.value === role;
              return (
                <Pressable
                  key={entry.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Sign in as ${entry.title}`}
                  onPress={() => {
                    setRole(entry.value);
                    setError('');
                  }}
                  style={[styles.roleCard, active ? styles.roleCardActive : null]}
                >
                  <View style={[styles.roleMark, active ? styles.roleMarkActive : null]}>
                    <Text style={[styles.roleMarkText, active ? { color: colors.creamOnDark } : null]}>{entry.mark}</Text>
                  </View>
                  <Text style={[styles.roleTitle, active ? { color: colors.ink } : null]}>{entry.title}</Text>
                  <Text style={styles.roleHint}>{entry.hint}</Text>
                </Pressable>
              );
            })}
          </View>

          <Field label="Employee code">
            <Input
              value={employeeCode}
              onChangeText={(value) => {
                setEmployeeCode(value.toUpperCase());
                setError('');
              }}
              placeholder="e.g. WAIT01"
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              maxLength={24}
              returnKeyType="next"
              style={{ fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', letterSpacing: 1 }}
            />
          </Field>

          <Field label="6-digit PIN">
            <Input
              value={pin}
              onChangeText={(value) => {
                setPin(value.replace(/\D/g, '').slice(0, 6));
                setError('');
              }}
              placeholder="••••••"
              keyboardType="number-pad"
              secureTextEntry
              maxLength={6}
              autoComplete="off"
              returnKeyType="done"
              onSubmitEditing={submit}
              style={{ letterSpacing: 6, fontSize: 17 }}
            />
          </Field>

          {error ? (
            <View style={{ marginBottom: 12 }}>
              <Banner tone="danger" message={error} />
              {networkHint ? (
                <Text style={styles.networkHint}>
                  Server: {API_BASE_URL}
                  {'\n'}Set EXPO_PUBLIC_API_URL in apps/mobile/.env if this is not your API address.
                </Text>
              ) : null}
            </View>
          ) : null}

          <Button
            label={submitting ? `Signing in as ${selectedRole.title.toLowerCase()}…` : `Sign in as ${selectedRole.title}`}
            variant="primary"
            loading={submitting}
            disabled={submitting}
            onPress={submit}
            style={{ minHeight: 52, borderRadius: 16 }}
          />

          <View style={styles.foot}>
            <Text style={styles.footText}>
              5 wrong PIN attempts lock the account for 15 minutes. Ask the owner to unlock it or reset your PIN.
            </Text>
            {selectedRole.value === 'WAITER' ? (
              <Text style={styles.footTextMuted}>
                Waiters can take table orders, edit or cancel before the kitchen starts, and mark Ready dishes Served.
              </Text>
            ) : (
              <Text style={styles.footTextMuted}>
                Chefs see live tickets and move them New → Preparing → Ready, and can adjust today’s prepared quantities.
              </Text>
            )}
          </View>
        </View>

        <View style={{ height: Math.max(insets.bottom, 16) + 12 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.forest },
  scroll: { flexGrow: 1, backgroundColor: colors.canvas },
  hero: {
    backgroundColor: colors.forest,
    paddingHorizontal: 22,
    paddingBottom: 52,
    overflow: 'hidden',
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  brandMark: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: colors.brand,
    borderWidth: 1,
    borderColor: 'rgba(255,241,214,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandLeaf: {
    width: 15,
    height: 20,
    backgroundColor: colors.creamOnDark,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 4,
    transform: [{ rotate: '8deg' }],
  },
  brandName: { fontSize: 16, fontWeight: '800', color: colors.creamOnDark, letterSpacing: 0.2 },
  brandTag: { fontSize: 10, fontWeight: '800', color: colors.mistOnDark, letterSpacing: 1.8, marginTop: 1 },
  heroTitle: { marginTop: 28, fontSize: 36, lineHeight: 40, fontWeight: '800', color: colors.creamOnDark, letterSpacing: -1 },
  heroCopy: { marginTop: 12, fontSize: 14, lineHeight: 21, color: colors.mistOnDark, maxWidth: 340 },
  sheet: {
    marginTop: -26,
    marginHorizontal: 14,
    backgroundColor: colors.surface,
    borderRadius: radius.sheet,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 20,
    shadowColor: '#211B18',
    shadowOpacity: 0.1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  label: { fontSize: 12.5, fontWeight: '700', color: colors.ink, marginBottom: 8 },
  roleRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  roleCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.surfaceMuted,
    padding: 12,
  },
  roleCardActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  roleMark: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleMarkActive: { backgroundColor: colors.forest },
  roleMarkText: { fontSize: 13.5, fontWeight: '800', color: colors.inkSoft },
  roleTitle: { marginTop: 8, fontSize: 15, fontWeight: '800', color: colors.inkSoft },
  roleHint: { marginTop: 2, fontSize: 11.5, lineHeight: 16, color: colors.muted },
  networkHint: { marginTop: 8, fontSize: 11.5, lineHeight: 17, color: colors.muted },
  foot: { marginTop: 16, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, gap: 8 },
  footText: { fontSize: 12, lineHeight: 18, color: colors.muted },
  footTextMuted: { fontSize: 12, lineHeight: 18, color: colors.muted },
});
