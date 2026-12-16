import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { apiRequest } from './src/api.js';
import { clearSession, loadSession, saveSession } from './src/storage.js';
import { LoginScreen } from './src/screens/LoginScreen.js';
import { ChefScreen } from './src/screens/ChefScreen.js';
import { WaiterScreen } from './src/screens/WaiterScreen.js';
import { colors } from './src/theme.js';

const Stack = createNativeStackNavigator();

const NOTICE_SIGNED_OUT = 'You’ve been signed out. Please sign in again.';
const NOTICE_SESSION_ENDED = 'Your session ended. Please sign in again.';

function BootScreen() {
  return (
    <View style={styles.boot}>
      <View style={styles.bootMark}>
        <View style={styles.bootLeaf} />
      </View>
      <Text style={styles.bootTitle}>Food QR</Text>
      <Text style={styles.bootSub}>Employee app</Text>
      <ActivityIndicator color={colors.brand} style={{ marginTop: 22 }} />
    </View>
  );
}

function HomeView({ session, onSignOut, onUnauthorized }) {
  if (session.staff.role === 'CHEF') {
    return <ChefScreen session={session} onSignOut={onSignOut} onUnauthorized={onUnauthorized} />;
  }
  return <WaiterScreen session={session} onSignOut={onSignOut} onUnauthorized={onUnauthorized} />;
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState(null);
  const [notice, setNotice] = useState('');
  const tokenRef = useRef(null);

  useEffect(() => {
    let active = true;
    (async () => {
      let stored = null;
      try {
        stored = await loadSession();
      } catch {
        stored = null;
      }
      const role = stored?.staff?.role;
      if (stored && role !== 'CHEF' && role !== 'WAITER') {
        await clearSession();
        stored = null;
      }
      if (!active) return;
      tokenRef.current = stored?.token || null;
      setSession(stored);
      setBooting(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleSignedIn = useCallback(async ({ token, staff }) => {
    if (staff.role !== 'CHEF' && staff.role !== 'WAITER') {
      setNotice('This account does not have a kitchen or floor role. Ask the owner for help.');
      return;
    }
    await saveSession({ token, staff });
    tokenRef.current = token;
    setSession({ token, staff });
    setNotice('');
  }, []);

  const endSession = useCallback(async (nextNotice) => {
    const token = tokenRef.current;
    tokenRef.current = null;
    if (token) {
      // Best-effort server logout; the bearer token is stateless and the local copy is wiped regardless.
      try {
        await apiRequest('/auth/employee/logout', { method: 'POST', token });
      } catch {
        // The session may already be invalid — clearing local storage is what matters.
      }
    }
    await clearSession();
    setSession(null);
    setNotice(nextNotice || '');
  }, []);

  const handleSignOut = useCallback(() => endSession(NOTICE_SIGNED_OUT), [endSession]);
  const handleUnauthorized = useCallback(() => endSession(NOTICE_SESSION_ENDED), [endSession]);

  return (
    <SafeAreaProvider>
      <StatusBar style={booting || session ? 'dark' : 'light'} />
      {booting ? (
        <BootScreen />
      ) : (
        <NavigationContainer>
          <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.canvas } }}>
            {session ? (
              <Stack.Screen name="Home">
                {() => (
                  <HomeView session={session} onSignOut={handleSignOut} onUnauthorized={handleUnauthorized} />
                )}
              </Stack.Screen>
            ) : (
              <Stack.Screen name="SignIn">
                {() => <LoginScreen initialNotice={notice} onSignedIn={handleSignedIn} />}
              </Stack.Screen>
            )}
          </Stack.Navigator>
        </NavigationContainer>
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  boot: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas, paddingHorizontal: 24 },
  bootMark: {
    width: 54,
    height: 54,
    borderRadius: 17,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bootLeaf: {
    width: 18,
    height: 24,
    backgroundColor: colors.creamOnDark,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 5,
    transform: [{ rotate: '8deg' }],
  },
  bootTitle: { marginTop: 14, fontSize: 22, fontWeight: '800', color: colors.ink, letterSpacing: -0.2 },
  bootSub: { marginTop: 3, fontSize: 12, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase', color: colors.muted },
});
