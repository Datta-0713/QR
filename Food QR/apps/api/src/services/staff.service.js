import bcrypt from 'bcryptjs';
import { Staff } from '../models/Staff.js';
import { serializeStaff } from './auth.service.js';
import { conflict, notFound } from '../utils/http-error.js';

const BCRYPT_ROUNDS = 10; // 6-digit PINs are rate-limited and locked; owner credentials use cost 12.

async function assertUniqueCode(employeeCode, exceptId = null) {
  const query = { employeeCode };
  if (exceptId) query._id = { $ne: exceptId };
  if (await Staff.exists(query)) throw conflict('EMPLOYEE_CODE_TAKEN', `Employee code ${employeeCode} is already in use.`);
}

export async function listStaff() {
  const staff = await Staff.find({}).sort({ active: -1, role: 1, name: 1 }).lean();
  return staff.map(serializeStaff);
}

export async function createStaff({ name, employeeCode, role, pin }) {
  const code = employeeCode.trim().toUpperCase();
  await assertUniqueCode(code);
  try {
    const staff = await Staff.create({ name: name.trim(), employeeCode: code, role, pinHash: await bcrypt.hash(String(pin), BCRYPT_ROUNDS) });
    return serializeStaff(staff);
  } catch (error) {
    if (error?.code === 11000) throw conflict('EMPLOYEE_CODE_TAKEN', `Employee code ${code} is already in use.`);
    throw error;
  }
}

export async function updateStaff(id, { name, role, active }) {
  const staff = await Staff.findById(id);
  if (!staff) throw notFound('Employee not found.');
  const previousRole = staff.role;
  const previousActive = staff.active;
  if (name !== undefined) staff.name = name.trim();
  if (role !== undefined) staff.role = role;
  if (active !== undefined) staff.active = active;
  // Deactivation or a role change revokes existing tokens so the old access cannot outlive the assignment.
  if ((role !== undefined && role !== previousRole) || (active !== undefined && active !== previousActive) || active === false) {
    staff.tokenVersion = (staff.tokenVersion || 1) + 1;
  }
  await staff.save();
  return serializeStaff(staff);
}

export async function resetStaffPin(id, { pin }) {
  const staff = await Staff.findById(id).select('+pinHash');
  if (!staff) throw notFound('Employee not found.');
  staff.pinHash = await bcrypt.hash(String(pin), BCRYPT_ROUNDS);
  staff.tokenVersion = (staff.tokenVersion || 1) + 1; // old mobile sessions must sign in again
  staff.failedAttempts = 0;
  staff.lockedUntil = null;
  await staff.save();
  return serializeStaff(staff);
}

/** Unlock a locked employee without changing the PIN. */
export async function unlockStaff(id) {
  const staff = await Staff.findById(id);
  if (!staff) throw notFound('Employee not found.');
  staff.failedAttempts = 0;
  staff.lockedUntil = null;
  await staff.save();
  return serializeStaff(staff);
}
