import { useEffect, useRef, useState } from 'react';
import Ably from 'ably';
import { apiRequest } from './api.js';

/**
 * Connect to the role-scoped Ably channel issued by POST /realtime/token.
 * MongoDB remains the source of truth: events only trigger a refetch.
 * When Ably is not configured (or fails to connect) the caller falls back to polling.
 */
export async function connectRealtime({ token, onEvent, onStatus }) {
  let closed = false;
  let client = null;
  let channel = null;

  const close = () => {
    closed = true;
    try {
      channel?.unsubscribe();
    } catch {
      // ignore
    }
    try {
      client?.close();
    } catch {
      // ignore
    }
  };

  onStatus?.('connecting');

  let issued;
  try {
    issued = await apiRequest('/realtime/token', { method: 'POST', body: {}, token });
  } catch {
    onStatus?.('polling');
    return { mode: 'polling', close };
  }

  if (!issued?.configured || !issued?.tokenRequest) {
    onStatus?.('polling');
    return { mode: 'polling', close };
  }

  try {
    client = new Ably.Realtime({
      authCallback: async (tokenParams, callback) => {
        try {
          const fresh = await apiRequest('/realtime/token', { method: 'POST', body: {}, token });
          if (fresh?.configured && fresh?.tokenRequest) callback(null, fresh.tokenRequest);
          else callback(new Error('Realtime is not configured on this server.'), null);
        } catch (error) {
          callback(error, null);
        }
      },
    });

    channel = client.channels.get(issued.channel);
    channel.subscribe((message) => {
      if (closed) return;
      const data = message?.data;
      if (data && typeof data === 'object') onEvent?.(data);
    });

    client.connection.on((stateChange) => {
      if (closed) return;
      const state = stateChange?.current || stateChange?.state;
      if (state === 'connected') onStatus?.('live');
      else if (state === 'failed' || state === 'suspended') onStatus?.('polling');
      else if (state === 'disconnected') onStatus?.('reconnecting');
    });

    return { mode: 'ably', close };
  } catch {
    close();
    onStatus?.('polling');
    return { mode: 'polling', close };
  }
}

/**
 * Live feed for employee screens: Ably when available, automatic polling otherwise.
 * `onEvent` receives role-safe ticket events; `onRefresh` is called by polling ticks.
 */
export function useRealtimeFeed({ token, enabled = true, onEvent, onRefresh, pollMs = 6000 }) {
  const [status, setStatus] = useState('connecting');
  const eventRef = useRef(onEvent);
  const refreshRef = useRef(onRefresh);

  // Keep the latest callbacks without tearing down the connection on every render.
  useEffect(() => {
    eventRef.current = onEvent;
    refreshRef.current = onRefresh;
  });

  useEffect(() => {
    if (!enabled || !token) return undefined;
    let active = true;
    let connection = null;
    setStatus('connecting');
    connectRealtime({
      token,
      onEvent: (event) => {
        if (active) eventRef.current?.(event);
      },
      onStatus: (next) => {
        if (active) setStatus(next);
      },
    }).then((conn) => {
      if (!active) {
        conn.close();
        return;
      }
      connection = conn;
      setStatus(conn.mode === 'polling' ? 'polling' : 'live');
    });
    return () => {
      active = false;
      connection?.close();
    };
  }, [token, enabled]);

  useEffect(() => {
    if (!enabled || status === 'live') return undefined;
    const id = setInterval(() => {
      refreshRef.current?.();
    }, pollMs);
    return () => clearInterval(id);
  }, [enabled, status, pollMs]);

  return status;
}
