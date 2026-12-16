import crypto from 'node:crypto';
import Ably from 'ably';
import { env, features } from '../config/env.js';

let restClient = null;
const CHANNEL_ROLES = ['OWNER', 'CHEF', 'WAITER'];

function client() {
  if (!features.ably) return null;
  if (!restClient) restClient = new Ably.Rest({ key: env.ablyApiKey });
  return restClient;
}

/** Stable channel name from the restaurant settings document id + verified role. */
export function channelNameFor(settings, role) {
  const normalized = role === 'OWNER' ? 'owner' : role === 'CHEF' ? 'chef' : 'waiter';
  return `fq:${String(settings._id)}:${normalized}`;
}

/**
 * Issues a short-lived Ably token request with minimal capability for exactly
 * one server-chosen channel. The client cannot ask for another channel or role.
 */
export async function createRealtimeTokenRequest(settings, role, actorId) {
  const ably = client();
  if (!ably) return { configured: false, tokenRequest: null, channel: channelNameFor(settings, role) };
  if (!CHANNEL_ROLES.includes(role)) throw new Error('Unsupported realtime role');
  const channel = channelNameFor(settings, role);
  const tokenRequest = await ably.auth.createTokenRequest({
    clientId: `${role.toLowerCase()}:${String(actorId)}`,
    capability: JSON.stringify({ [channel]: ['subscribe'] }),
    ttl: 60 * 60 * 1000,
  });
  return { configured: true, tokenRequest, channel };
}

export function newEventId() {
  return crypto.randomUUID();
}

/**
 * Publish after MongoDB has committed. Failures are logged and swallowed: Ably is
 * a notification transport, never the source of truth, and clients refetch.
 */
export async function publishToRole(settings, role, event) {
  const ably = client();
  if (!ably) return false;
  try {
    const channel = ably.channels.get(channelNameFor(settings, role));
    await channel.publish(event.type, event);
    return true;
  } catch (error) {
    if (env.logLevel !== 'silent') {
      console.error(`[realtime] publish failed for ${role}:`, error?.message || error);
    }
    return false;
  }
}

/** Publish role-safe variants. Payloads for chef/waiter never contain money or payment state. */
export async function publishRoleEvents(settings, eventsByRole) {
  if (!features.ably) return;
  await Promise.all(
    Object.entries(eventsByRole).map(([role, events]) =>
      Promise.all((events || []).filter(Boolean).map((event) => publishToRole(settings, role, event))),
    ),
  );
}
