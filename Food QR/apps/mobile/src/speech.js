import * as Speech from 'expo-speech';

/**
 * Sequential Hindi announcement queue with eventId deduplication.
 * Speech is a convenience; the ticket list on screen is always the source of truth.
 * Injectable `speak` implementation keeps the queue testable without a device.
 */
export function createSpeechAnnouncer({ speakImplementation, maxRemembered = 300 } = {}) {
  const remembered = new Set();
  const pending = [];
  let speaking = false;

  const defaultSpeak = (text, options) =>
    new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      try {
        Speech.speak(text, {
          language: 'hi-IN',
          pitch: 1,
          ...options,
          onDone: finish,
          onStopped: finish,
          onError: finish,
        });
      } catch {
        finish();
      }
    });

  const speak = speakImplementation || defaultSpeak;

  function remember(eventId) {
    remembered.add(eventId);
    if (remembered.size > maxRemembered) {
      const oldest = remembered.values().next().value;
      remembered.delete(oldest);
    }
  }

  async function drain() {
    if (speaking) return;
    const next = pending.shift();
    if (!next) return;
    speaking = true;
    try {
      await speak(next.text, next.options);
    } catch {
      // Ignore speech failures.
    } finally {
      speaking = false;
      if (pending.length) drain();
    }
  }

  /**
   * Queue an event's announcement. Reconnect replays and duplicate deliveries carry
   * the same eventId, so each announcement is spoken at most once.
   */
  function announce(event, { enabled = true, rate = 0.92, volume = 1 } = {}) {
    if (!enabled) return false;
    const eventId = event?.eventId || event?.announcement?.eventId;
    const text = event?.announcement?.speechText;
    if (!eventId || !text) return false;
    if (remembered.has(eventId)) return false;
    remember(eventId);
    pending.push({ text, options: { rate, volume } });
    drain();
    return true;
  }

  function clear() {
    pending.length = 0;
    try {
      Speech.stop();
    } catch {
      // Speech may be unavailable on this platform.
    }
  }

  return { announce, clear };
}
