import { describe, it, expect, vi } from 'vitest';
import { createAnnouncementQueue, pickHindiVoice } from './speech.js';

const event = (eventId, text) => ({ eventId, announcement: { speechText: text } });

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('createAnnouncementQueue', () => {
  it('speaks events in order, one at a time', async () => {
    const first = deferred();
    const spoken = [];
    const speak = vi.fn((text) => {
      spoken.push(text);
      return spoken.length === 1 ? first.promise : Promise.resolve();
    });
    const queue = createAnnouncementQueue({ speak });

    expect(queue.announce(event('e1', 'पहला'))).toBe(true);
    expect(queue.announce(event('e2', 'दूसरा'))).toBe(true);
    expect(queue.announce(event('e3', 'तीसरा'))).toBe(true);

    // Only the first utterance has started; the others wait in the queue.
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenLastCalledWith('पहला');
    expect(queue.pendingCount()).toBe(2);

    first.resolve();
    await first.promise;
    await vi.waitFor(() => expect(speak).toHaveBeenCalledTimes(3));
    expect(spoken).toEqual(['पहला', 'दूसरा', 'तीसरा']);
    expect(queue.pendingCount()).toBe(0);
  });

  it('deduplicates replayed events by event ID', async () => {
    const speak = vi.fn(async () => {});
    const queue = createAnnouncementQueue({ speak });
    const sample = event('evt-1', 'टेबल नंबर एक');

    expect(queue.announce(sample)).toBe(true);
    expect(queue.announce(sample)).toBe(false);
    expect(queue.announce({ ...sample })).toBe(false);
    expect(queue.hasAnnounced('evt-1')).toBe(true);
    await vi.waitFor(() => expect(speak).toHaveBeenCalledTimes(1));
    expect(speak).toHaveBeenCalledWith('टेबल नंबर एक');
  });

  it('ignores events without an id or speech text', () => {
    const speak = vi.fn(async () => {});
    const queue = createAnnouncementQueue({ speak });
    expect(queue.announce(null)).toBe(false);
    expect(queue.announce({ announcement: { speechText: 'x' } })).toBe(false);
    expect(queue.announce({ eventId: 'a' })).toBe(false);
    expect(queue.announce({ eventId: 'b', announcement: {} })).toBe(false);
    expect(speak).not.toHaveBeenCalled();
  });

  it('remembers muted events so they are not spoken when sound is enabled later', async () => {
    const speak = vi.fn(async () => {});
    let enabled = false;
    const queue = createAnnouncementQueue({ speak, isEnabled: () => enabled });
    expect(queue.announce(event('muted-1', 'x'))).toBe(false);
    expect(queue.hasAnnounced('muted-1')).toBe(true);
    enabled = true;
    expect(queue.announce(event('muted-1', 'x'))).toBe(false);
    expect(speak).not.toHaveBeenCalled();
  });

  it('keeps going when an utterance fails', async () => {
    const speak = vi.fn().mockRejectedValueOnce(new Error('voice unavailable')).mockResolvedValueOnce(undefined);
    const queue = createAnnouncementQueue({ speak });
    queue.announce(event('f1', 'one'));
    queue.announce(event('f2', 'two'));
    await vi.waitFor(() => expect(speak).toHaveBeenCalledTimes(2));
    expect(speak).toHaveBeenLastCalledWith('two');
  });

  it('speaks test announcements without recording them as events', async () => {
    const speak = vi.fn(async () => {});
    const queue = createAnnouncementQueue({ speak });
    queue.test('');
    queue.test('टेस्ट');
    await vi.waitFor(() => expect(speak).toHaveBeenCalledWith('टेस्ट'));
    expect(queue.pendingCount()).toBe(0);
  });

  it('drops queued announcements on clear but still waits for the active utterance', async () => {
    const first = deferred();
    const speak = vi.fn(() => first.promise);
    const queue = createAnnouncementQueue({ speak });
    queue.announce(event('c1', 'one'));
    queue.announce(event('c2', 'two'));
    queue.clear();
    expect(queue.pendingCount()).toBe(0);
    first.resolve();
    await first.promise;
    expect(speak).toHaveBeenCalledTimes(1);
  });

  it('bounds the remembered event IDs', () => {
    const queue = createAnnouncementQueue({ speak: async () => {}, maxRemembered: 2 });
    queue.announce(event('r1', 'a'));
    queue.announce(event('r2', 'b'));
    queue.announce(event('r3', 'c'));
    expect(queue.hasAnnounced('r1')).toBe(false);
    expect(queue.hasAnnounced('r2')).toBe(true);
    expect(queue.hasAnnounced('r3')).toBe(true);
  });
});

describe('pickHindiVoice', () => {
  const voices = [
    { name: 'English', lang: 'en-IN' },
    { name: 'Hindi', lang: 'hi-IN' },
    { name: 'Hindi generic', lang: 'hi' },
  ];

  it('prefers an exact hi-IN voice', () => {
    expect(pickHindiVoice(voices).name).toBe('Hindi');
    expect(pickHindiVoice([{ name: 'A', lang: 'en-US' }, { name: 'B', lang: 'hi_IN' }]).name).toBe('B');
  });

  it('falls back to another Hindi voice', () => {
    expect(pickHindiVoice([{ name: 'A', lang: 'en-US' }, { name: 'B', lang: 'hi' }]).name).toBe('B');
  });

  it('returns null when no Hindi voice exists or input is invalid', () => {
    expect(pickHindiVoice([{ name: 'A', lang: 'en-US' }])).toBeNull();
    expect(pickHindiVoice([])).toBeNull();
    expect(pickHindiVoice(null)).toBeNull();
  });
});
