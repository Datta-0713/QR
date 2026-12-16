import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Ably from 'ably';
import { api } from '../lib/api.js';

/**
 * Owner realtime connection. MongoDB remains the source of truth: every event
 * simply invalidates queries (or triggers a refetch). Ably is optional in local
 * development; when it is not configured or drops, a modest polling fallback
 * keeps the board current instead of pretending to be realtime.
 */
export function useOwnerRealtime({ onEvent } = {}) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('connecting');
  const handlerRef = useRef(onEvent);

  // Keep the latest event handler without re-subscribing the realtime channel.
  useEffect(() => {
    handlerRef.current = onEvent;
  });

  const refresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['owner'] });
  }, [queryClient]);

  useEffect(() => {
    let disposed = false;
    let client = null;
    let channel = null;
    let pollTimer = null;

    const refreshIfActive = () => {
      if (!disposed) refresh();
    };

    const invalidateAll = () => {
      if (disposed) return;
      queryClient.invalidateQueries({ queryKey: ['owner'] });
    };

    const startPolling = () => {
      if (disposed || pollTimer) return;
      setStatus('polling');
      // A slow safety net only while realtime is unavailable — never the primary transport.
      pollTimer = window.setInterval(refreshIfActive, 7000);
    };

    const stopPolling = () => {
      if (pollTimer) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') refreshIfActive();
    };
    const handleOnline = () => {
      refreshIfActive();
      if (client?.connection?.connect) {
        try {
          client.connection.connect();
        } catch {
          // Ably auto-reconnects on its own; refetch already keeps the UI usable.
        }
      }
    };
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);

    async function connect() {
      try {
        const realtime = await api('/realtime/token', { method: 'POST', body: {} });
        if (disposed) return;
        if (!realtime.configured || !realtime.tokenRequest) {
          startPolling();
          return;
        }
        client = new Ably.Realtime({
          authCallback: async (tokenParams, callback) => {
            try {
              const next = await api('/realtime/token', { method: 'POST', body: {} });
              if (!next.tokenRequest) throw new Error('Realtime is not configured');
              callback(null, next.tokenRequest);
            } catch (error) {
              callback(error, null);
            }
          },
        });
        client.connection.on('connecting', () => !disposed && setStatus((old) => (old === 'connected' ? 'reconnecting' : 'connecting')));
        client.connection.on('connected', () => {
          if (disposed) return;
          stopPolling();
          setStatus('connected');
          refresh(); // reconcile anything missed while disconnected
        });
        client.connection.on('disconnected', () => {
          if (disposed) return;
          setStatus('reconnecting');
          startPolling();
        });
        client.connection.on('suspended', () => {
          if (disposed) return;
          setStatus('reconnecting');
          startPolling();
        });
        client.connection.on('failed', () => {
          if (disposed) return;
          setStatus('polling');
          startPolling();
        });
        channel = client.channels.get(realtime.channel);
        channel.subscribe((message) => {
          if (disposed) return;
          const payload = message?.data || {};
          invalidateAll();
          handlerRef.current?.(payload);
        });
      } catch {
        if (!disposed) startPolling();
      }
    }

    connect();
    return () => {
      disposed = true;
      stopPolling();
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
      try {
        channel?.unsubscribe();
        client?.close();
      } catch {
        // ignore cleanup errors
      }
    };
  }, [queryClient, refresh]);

  return { status, refresh };
}
