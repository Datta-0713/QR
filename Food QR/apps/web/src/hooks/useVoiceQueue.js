import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createAnnouncementQueue, pickHindiVoice } from '../lib/speech.js';

const STORAGE_KEY = 'fq_voice_enabled';
const RATE_KEY = 'fq_voice_rate';
const VOLUME_KEY = 'fq_voice_volume';

function readStored(key, fallback) {
  try {
    const value = window.localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

function writeStored(key, value) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // private mode / storage disabled — voice still works for this page session
  }
}

/** On-device browser Hindi TTS. No paid voice API; visual state remains the source of truth. */
export function useVoiceQueue() {
  const [enabled, setEnabledState] = useState(() => readStored(STORAGE_KEY, '0') === '1');
  const [rate, setRateState] = useState(() => Number(readStored(RATE_KEY, '0.95')) || 0.95);
  const [volume, setVolumeState] = useState(() => {
    const stored = Number(readStored(VOLUME_KEY, '1'));
    return Number.isFinite(stored) ? stored : 1;
  });
  const [voices, setVoices] = useState([]);
  const enabledRef = useRef(enabled);
  const rateRef = useRef(rate);
  const volumeRef = useRef(volume);

  // Speech callbacks read these refs at utterance time, so they must follow the latest settings.
  useEffect(() => {
    enabledRef.current = enabled;
    rateRef.current = rate;
    volumeRef.current = volume;
  }, [enabled, rate, volume]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined;
    const loadVoices = () => setVoices(window.speechSynthesis.getVoices());
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
  }, []);

  const speak = useCallback(
    (text) =>
      new Promise((resolve) => {
        if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
          resolve();
          return;
        }
        try {
          const utterance = new SpeechSynthesisUtterance(String(text));
          utterance.lang = 'hi-IN';
          const voice = pickHindiVoice(window.speechSynthesis.getVoices());
          if (voice) utterance.voice = voice;
          utterance.rate = rateRef.current;
          utterance.volume = volumeRef.current;
          utterance.onend = () => resolve();
          utterance.onerror = () => resolve();
          window.speechSynthesis.speak(utterance);
        } catch {
          resolve();
        }
      }),
    [],
  );

  // The queue lives in a ref, created after mount, and reads the enabled flag when an event arrives.
  // `announce` and `test` stay stable so subscribers can depend on them without re-subscribing.
  const queueRef = useRef(null);
  useEffect(() => {
    const instance = createAnnouncementQueue({
      speak,
      isEnabled: () => enabledRef.current === true,
    });
    queueRef.current = instance;
    return () => {
      instance.clear();
      queueRef.current = null;
    };
  }, [speak]);

  const announce = useCallback((event) => queueRef.current?.announce(event), []);
  const test = useCallback((text) => queueRef.current?.test(text), []);

  const setEnabled = useCallback((value) => {
    const next = Boolean(value);
    setEnabledState(next);
    writeStored(STORAGE_KEY, next ? '1' : '0');
    if (!next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  const setRate = useCallback((value) => {
    const next = Math.min(1.5, Math.max(0.5, Number(value) || 0.95));
    setRateState(next);
    writeStored(RATE_KEY, next);
  }, []);

  const setVolume = useCallback((value) => {
    const next = Math.min(1, Math.max(0, Number(value)));
    setVolumeState(Number.isFinite(next) ? next : 1);
    writeStored(VOLUME_KEY, Number.isFinite(next) ? next : 1);
  }, []);

  const hindiVoice = useMemo(() => pickHindiVoice(voices), [voices]);
  const speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

  return {
    enabled,
    setEnabled,
    rate,
    setRate,
    volume,
    setVolume,
    announce,
    test,
    speechSupported,
    hindiVoiceAvailable: Boolean(hindiVoice),
  };
}

export function hasStoredVoicePreference() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}
