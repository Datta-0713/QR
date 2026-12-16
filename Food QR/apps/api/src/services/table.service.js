import QRCode from 'qrcode';
import { env } from '../config/env.js';
import { DiningTable } from '../models/Table.js';
import { Order } from '../models/Order.js';
import { decryptSecret, encryptSecret, randomToken, sha256Hex } from '../utils/crypto.js';
import { conflict, notFound } from '../utils/http-error.js';
import { getSettings } from './settings.service.js';

function newTableCredentials() {
  const token = randomToken(24);
  return { token, qrTokenHash: sha256Hex(token), qrTokenEncrypted: encryptSecret(token) };
}

export function buildQrUrl(token) {
  return `${env.appBaseUrl}/q/${token}`;
}

async function qrForToken(token) {
  const url = buildQrUrl(token);
  const svg = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, width: 320 });
  return { publicUrl: url, qrSvg: svg, qrDataUrl: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}` };
}

async function serializeOwnerTable(doc) {
  const table = doc.toObject ? doc.toObject({ select: true }) : doc;
  let qr = { publicUrl: '', qrSvg: '', qrDataUrl: '' };
  if (table.active) {
    const token = decryptSecret(table.qrTokenEncrypted);
    if (token) qr = await qrForToken(token);
  }
  return {
    id: String(table._id),
    label: table.label,
    sortOrder: table.sortOrder ?? 0,
    active: table.active,
    qrRotatedAt: table.qrRotatedAt,
    createdAt: table.createdAt,
    updatedAt: table.updatedAt,
    ...qr,
  };
}

export async function listOwnerTables() {
  const tables = await DiningTable.find({}).select('+qrTokenEncrypted').sort({ sortOrder: 1, createdAt: 1 });
  return Promise.all(tables.map(serializeOwnerTable));
}

export async function getTableForQrToken(token) {
  if (!token || typeof token !== 'string' || token.length < 16) return null;
  return DiningTable.findOne({ qrTokenHash: sha256Hex(token), active: true }).select('+qrTokenEncrypted');
}

async function assertLabelAvailable(label, exceptId = null) {
  const query = { label: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') };
  if (exceptId) query._id = { $ne: exceptId };
  if (await DiningTable.exists(query)) throw conflict('TABLE_LABEL_TAKEN', `A table named "${label}" already exists.`);
}

export async function createTable({ label, sortOrder }) {
  const clean = label.trim();
  await assertLabelAvailable(clean);
  const { qrTokenHash, qrTokenEncrypted } = newTableCredentials();
  const order = Number.isInteger(sortOrder) ? sortOrder : await DiningTable.countDocuments({});
  const table = await DiningTable.create({ label: clean, sortOrder: order, qrTokenHash, qrTokenEncrypted });
  return serializeOwnerTable(await DiningTable.findById(table._id).select('+qrTokenEncrypted'));
}

export async function updateTable(id, { label, sortOrder, active }) {
  const table = await DiningTable.findById(id).select('+qrTokenEncrypted');
  if (!table) throw notFound('Table not found.');
  if (label !== undefined) {
    const clean = label.trim();
    await assertLabelAvailable(clean, table._id);
    table.label = clean;
  }
  if (sortOrder !== undefined) table.sortOrder = sortOrder;
  if (active !== undefined) table.active = active;
  await table.save();
  return serializeOwnerTable(table);
}

export async function regenerateTableQr(id) {
  const table = await DiningTable.findById(id).select('+qrTokenEncrypted');
  if (!table) throw notFound('Table not found.');
  const { qrTokenHash, qrTokenEncrypted } = newTableCredentials();
  table.qrTokenHash = qrTokenHash;
  table.qrTokenEncrypted = qrTokenEncrypted;
  table.qrRotatedAt = new Date();
  await table.save();
  return serializeOwnerTable(table);
}

export async function deleteTable(id) {
  const table = await DiningTable.findById(id);
  if (!table) throw notFound('Table not found.');
  const openOrders = await Order.exists({ table: table._id, paymentStatus: 'UNPAID' });
  if (openOrders) {
    throw conflict('TABLE_HAS_OPEN_ORDERS', 'This table has unpaid tickets. Settle them first, or deactivate the table instead.');
  }
  await DiningTable.deleteOne({ _id: table._id });
}

/** Active tables for staff manual order selection (no QR secrets returned). */
export async function listActiveTablesForStaff() {
  const tables = await DiningTable.find({ active: true }).sort({ sortOrder: 1, createdAt: 1 }).lean();
  return tables.map((table) => ({ id: String(table._id), label: table.label, sortOrder: table.sortOrder, active: table.active }));
}

export async function listActiveTablesPublic() {
  const tables = await DiningTable.find({ active: true }).sort({ sortOrder: 1, createdAt: 1 }).lean();
  return tables.map((table) => ({ id: String(table._id), label: table.label }));
}

export async function resolvePublicTable(token) {
  const table = await getTableForQrToken(token);
  if (!table) return null;
  const settings = await getSettings();
  return { table: { id: String(table._id), label: table.label }, settings };
}
