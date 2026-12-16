/**
 * Sequential announcement queue with event-ID deduplication.
 * Pure and injectable so replay/reconnect behaviour can be unit tested.
 */
export function createAnnouncementQueue({ speak, isEnabled = () => true, maxRemembered = 500 }) {
  const pending = [];
  const announced = new Set();
  let speaking = false;

  function remember(eventId) {
    announced.add(eventId);
    if (announced.size > maxRemembered) {
      const oldest = announced.values().next().value;
      announced.delete(oldest);
    }
  }

  async function drain() {
    if (speaking) return;
    const next = pending.shift();
    if (!next) return;
    speaking = true;
    try {
      await speak(next.text);
    } catch {
      // Speech is an enhancement; a failed utterance must never break the UI.
    } finally {
      speaking = false;
      if (pending.length) drain();
    }
  }

  /** Announce an Ably event if it carries speech text and has not been heard before. */
  function announce(event) {
    const eventId = event?.eventId;
    const text = event?.announcement?.speechText;
    if (!eventId || !text) return false;
    if (announced.has(eventId)) return false; // duplicate delivery / reconnect replay
    remember(eventId);
    if (!isEnabled()) return false;
    pending.push({ eventId, text });
    drain();
    return true;
  }

  function test(text) {
    if (!text) return;
    pending.push({ eventId: `test:${Date.now()}:${Math.random()}`, text });
    drain();
  }

  function clear() {
    pending.length = 0;
  }

  return {
    announce,
    test,
    clear,
    hasAnnounced: (eventId) => announced.has(eventId),
    pendingCount: () => pending.length,
  };
}

/** Choose the best available Hindi voice, or null so the browser can fall back gracefully. */
export function pickHindiVoice(voices = []) {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const exact = voices.find((voice) => /^hi[-_]IN$/i.test(voice.lang || ''));
  if (exact) return exact;
  const hindi = voices.find((voice) => /^hi([-_]|$)/i.test(voice.lang || ''));
  if (hindi) return hindi;
  return null;
}
