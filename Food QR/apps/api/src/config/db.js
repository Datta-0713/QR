import mongoose from 'mongoose';
import { env } from './env.js';

mongoose.set('strictQuery', true);

let connectPromise = null;
let memoryServer = null;

async function connect() {
  let uri = env.mongodbUri;
  if (!uri) {
    if (env.isProd) throw new Error('MONGODB_URI is required in production.');
    // Local development convenience: an ephemeral single-node replica set so
    // MongoDB transactions work exactly as they do on Atlas. Data is reset when
    // the API process exits; use Atlas (or set MONGODB_URI) for durable data.
    const { MongoMemoryReplSet } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
      instanceOpts: [{ dbName: 'foodqr' }],
    });
    uri = memoryServer.getUri('foodqr');
    if (!env.isTest) {
      console.info('[food-qr] MONGODB_URI is not set — using an ephemeral local MongoDB replica set for development.');
    }
  }
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 12000,
    autoIndex: true,
  });
  return mongoose.connection;
}

/** Connect once. Safe to call from server.js and from the Vercel handler. */
export async function connectDatabase() {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  if (!connectPromise) {
    connectPromise = connect().catch((error) => {
      connectPromise = null;
      throw error;
    });
  }
  return connectPromise;
}

/** Middleware helper — the Vercel function has no long-lived boot step. */
export async function ensureDatabase() {
  if (mongoose.connection.readyState === 1) return;
  await connectDatabase();
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
  connectPromise = null;
}

export function databaseStatus() {
  const states = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
  return states[mongoose.connection.readyState] || 'unknown';
}
