import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Owner } from '../models/Owner.js';
import { Staff } from '../models/Staff.js';
import { RestaurantSettings } from '../models/RestaurantSettings.js';
import { DEFAULT_BUSINESS_DAY_START, DEFAULT_TIMEZONE } from '../utils/constants.js';
import { safeEqual } from '../utils/crypto.js';
import { conflict, HttpError, unauthorized } from '../utils/http-error.js';

const BCRYPT_ROUNDS = 12;
const MAX_PIN_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
// Compared against when an account does not exist so response timing is less revealing.
const DUMMY_HASH = bcrypt.hashSync('food-qr-dummy-credential', 10);

export function serializeOwner(owner) {
  return {
    id: String(owner._id),
    email: owner.email,
    name: owner.name,
    active: owner.active,
    createdAt: owner.createdAt,
  };
}

export function serializeStaff(staff) {
  return {
    id: String(staff._id),
    name: staff.name,
    employeeCode: staff.employeeCode,
    role: staff.role,
    active: staff.active,
    lockedUntil: staff.lockedUntil || null,
    createdAt: staff.createdAt,
    updatedAt: staff.updatedAt,
  };
}

export async function ownerExists() {
  return (await Owner.exists({})) !== null;
}

/** One-time first-run setup. The database refuses a second owner (unique singletonKey). */
export async function bootstrapOwner({ name, email, password, restaurantName, bootstrapSecret }) {
  if (await ownerExists()) {
    throw conflict('OWNER_ALREADY_EXISTS', 'The owner account already exists. Please sign in instead.');
  }
  if (env.ownerBootstrapSecret && !safeEqual(bootstrapSecret || '', env.ownerBootstrapSecret)) {
    throw new HttpError(403, 'BOOTSTRAP_SECRET_REQUIRED', 'A valid owner bootstrap secret is required for first-run setup.');
  }
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const session = await mongoose.startSession();
  let owner;
  try {
    await session.withTransaction(async () => {
      const existing = await Owner.findOne({}).session(session);
      if (existing) throw conflict('OWNER_ALREADY_EXISTS', 'The owner account already exists. Please sign in instead.');
      [owner] = await Owner.create(
        [{ name: name.trim(), email: email.trim().toLowerCase(), passwordHash }],
        { session },
      );
      await RestaurantSettings.findOneAndUpdate(
        { singletonKey: 'default' },
        {
          $setOnInsert: {
            singletonKey: 'default',
            name: restaurantName?.trim() || 'My Restaurant',
            timezone: DEFAULT_TIMEZONE,
            businessDayStartTime: DEFAULT_BUSINESS_DAY_START,
          },
        },
        { upsert: true, returnDocument: 'after', session, setDefaultsOnInsert: true },
      );
    });
  } catch (error) {
    if (error?.code === 11000) throw conflict('OWNER_ALREADY_EXISTS', 'The owner account already exists. Please sign in instead.');
    throw error;
  } finally {
    await session.endSession();
  }
  return owner;
}

const MAX_OWNER_ATTEMPTS = 8;

export async function loginOwner({ email, password }) {
  const owner = await Owner.findOne({ email: String(email || '').trim().toLowerCase() }).select('+passwordHash');
  if (owner?.lockedUntil && owner.lockedUntil.getTime() > Date.now()) {
    const minutes = Math.max(1, Math.ceil((owner.lockedUntil.getTime() - Date.now()) / 60_000));
    throw new HttpError(423, 'ACCOUNT_LOCKED', `Too many sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
  }
  const hash = owner?.passwordHash || DUMMY_HASH;
  const ok = await bcrypt.compare(String(password || ''), hash);
  if (!owner || !ok) {
    if (owner) {
      const attempts = (owner.failedAttempts || 0) + 1;
      const update = { failedAttempts: attempts, lockedUntil: null };
      if (attempts >= MAX_OWNER_ATTEMPTS) {
        update.failedAttempts = 0;
        update.lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60_000);
      }
      await Owner.updateOne({ _id: owner._id }, { $set: update });
    }
    throw unauthorized('Invalid email or password.');
  }
  if (!owner.active) throw new HttpError(403, 'ACCOUNT_DISABLED', 'This owner account is disabled.');
  if (owner.failedAttempts || owner.lockedUntil) {
    await Owner.updateOne({ _id: owner._id }, { $set: { failedAttempts: 0, lockedUntil: null } });
  }
  return owner;
}

export async function changeOwnerPassword(ownerId, { currentPassword, newPassword }) {
  const owner = await Owner.findById(ownerId).select('+passwordHash');
  if (!owner) throw unauthorized();
  const ok = await bcrypt.compare(String(currentPassword || ''), owner.passwordHash);
  if (!ok) throw new HttpError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
  owner.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  owner.tokenVersion = (owner.tokenVersion || 1) + 1;
  await owner.save();
  return owner;
}

async function registerStaffFailure(staff) {
  const attempts = (staff.failedAttempts || 0) + 1;
  const update = { failedAttempts: attempts, lockedUntil: null };
  if (attempts >= MAX_PIN_ATTEMPTS) {
    update.lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60_000);
    update.failedAttempts = 0;
  }
  await Staff.updateOne({ _id: staff._id }, { $set: update });
}

/**
 * Verifies employee code + PIN + the assigned role. Selecting a different role on
 * the login screen can never elevate permissions: the database row is authoritative.
 */
export async function loginStaff({ employeeCode, pin, role }) {
  const code = String(employeeCode || '').trim().toUpperCase();
  const staff = await Staff.findOne({ employeeCode: code }).select('+pinHash');
  if (!staff) {
    await bcrypt.compare(String(pin || ''), DUMMY_HASH);
    throw unauthorized('Invalid employee code, PIN, or role.');
  }
  if (staff.lockedUntil && staff.lockedUntil.getTime() > Date.now()) {
    const minutes = Math.max(1, Math.ceil((staff.lockedUntil.getTime() - Date.now()) / 60_000));
    throw new HttpError(423, 'ACCOUNT_LOCKED', `Too many wrong attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
  }
  const pinOk = await bcrypt.compare(String(pin || ''), staff.pinHash);
  // A wrong role is treated as a failed credential attempt and gets the same generic error.
  if (!pinOk || staff.role !== role) {
    await registerStaffFailure(staff);
    throw unauthorized('Invalid employee code, PIN, or role.');
  }
  if (!staff.active) {
    throw new HttpError(403, 'ACCOUNT_DISABLED', 'This employee account is inactive. Ask the owner to reactivate it.');
  }
  if (staff.failedAttempts || staff.lockedUntil) {
    await Staff.updateOne({ _id: staff._id }, { $set: { failedAttempts: 0, lockedUntil: null } });
  }
  return staff;
}
