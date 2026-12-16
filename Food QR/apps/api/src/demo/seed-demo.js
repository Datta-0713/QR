import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';
import { Owner } from '../models/Owner.js';
import { Staff } from '../models/Staff.js';
import { MenuCategory } from '../models/MenuCategory.js';
import { MenuItem } from '../models/MenuItem.js';
import { DailySalesSummary } from '../models/DailySalesSummary.js';
import { DailyItemSales } from '../models/DailyItemSales.js';
import { bootstrapOwner } from '../services/auth.service.js';
import { createStaff } from '../services/staff.service.js';
import { createTable } from '../services/table.service.js';
import { updateSettings, getSettings, resolveBusinessDate } from '../services/settings.service.js';
import { ensureDailyPreparation } from '../services/preparation.service.js';
import { createOrder, editLineQuantity, updateLineStatus, settleSelectedOrders } from '../services/order.service.js';
import { businessDayRange, addDays } from '../utils/time.js';

/**
 * Local demo data for Food QR. Only meant for development, previews and evaluation.
 * The owner password is generated at seed time and written to a gitignored file.
 */
export const DEMO_STAFF = Object.freeze([
  { name: 'Imran Qureshi', employeeCode: 'CHEF01', role: 'CHEF', pin: '246810' },
  { name: 'Priya Nair', employeeCode: 'WAIT01', role: 'WAITER', pin: '135790' },
  { name: 'Rohit Verma', employeeCode: 'WAIT02', role: 'WAITER', pin: '135791' },
]);

const CATEGORIES = [
  { name: 'Starters & Chaat', sortOrder: 0 },
  { name: 'From the Tandoor', sortOrder: 1 },
  { name: 'North Indian Mains', sortOrder: 2 },
  { name: 'Breads & Biryani', sortOrder: 3 },
  { name: 'Sips & Sweets', sortOrder: 4 },
];

const DISHES = [
  {
    slug: 'paneer-tikka',
    name: 'Paneer Tikka',
    category: 'Starters & Chaat',
    foodType: 'VEG',
    description: 'Smoked cottage cheese in a hung-curd and ajwain marinade, charred peppers, mint chutney.',
    image: '/demo-food/paneer-tikka-tandoori-skewers.webp',
    stockUnit: 'g',
    standard: 5760,
    variants: [
      { name: 'Half', pricePaise: 28000, consumptionAmount: 180 },
      { name: 'Full', pricePaise: 46000, consumptionAmount: 320 },
    ],
  },
  {
    slug: 'malai-tikka',
    name: 'Chicken Malai Tikka',
    category: 'Starters & Chaat',
    foodType: 'NON_VEG',
    description: 'Creamy cardamom and cheese marinade, tandoor-kissed chicken with pickled onions.',
    image: '/demo-food/chicken-malai-tikka-skewers.webp',
    stockUnit: 'g',
    standard: 3600,
    variants: [
      { name: 'Half', pricePaise: 33000, consumptionAmount: 200 },
      { name: 'Full', pricePaise: 56000, consumptionAmount: 360 },
    ],
  },
  {
    slug: 'dahi-kebab',
    name: 'Dahi Ke Kebab',
    category: 'Starters & Chaat',
    foodType: 'VEG',
    description: 'Crisp hung-curd kebab with green chilli and coriander, served with beetroot chutney.',
    image: '/demo-food/dahi-ke-kebab-platter.webp',
    stockUnit: 'pcs',
    standard: 24,
    variants: [
      { name: '2 pcs', pricePaise: 17000, consumptionAmount: 2 },
      { name: '4 pcs', pricePaise: 31000, consumptionAmount: 4 },
    ],
  },
  {
    slug: 'tandoori-chicken',
    name: 'Tandoori Chicken',
    category: 'From the Tandoor',
    foodType: 'NON_VEG',
    description: 'Overnight yoghurt and Kashmiri chilli marinade, finished in the clay tandoor.',
    image: '/demo-food/tandoori-chicken-roast.webp',
    stockUnit: 'g',
    standard: 4550,
    variants: [
      { name: 'Half', pricePaise: 43000, consumptionAmount: 350 },
      { name: 'Full', pricePaise: 78000, consumptionAmount: 650 },
    ],
  },
  {
    slug: 'tandoori-mushroom',
    name: 'Tandoori Mushroom',
    category: 'From the Tandoor',
    foodType: 'VEG',
    description: 'Button mushrooms tossed with ajwain and black pepper, basted with brown butter.',
    image: '/demo-food/tandoori-mushroom-skewers.webp',
    stockUnit: 'g',
    standard: 1760,
    variants: [{ name: 'Regular', pricePaise: 32000, consumptionAmount: 220 }],
  },
  {
    slug: 'soya-chaap',
    name: 'Soya Chaap Tikka',
    category: 'From the Tandoor',
    foodType: 'VEG',
    description: 'Malai-marinated soy chaap with smoky edges and pudina chutney.',
    image: '/demo-food/soya-chaap-masala.webp',
    stockUnit: 'g',
    standard: 2000,
    variants: [{ name: 'Regular', pricePaise: 29000, consumptionAmount: 250 }],
  },
  {
    slug: 'dal-makhani',
    name: 'Dal Makhani',
    category: 'North Indian Mains',
    foodType: 'VEG',
    description: 'Black urad simmered overnight, finished with white butter and a swirl of cream.',
    image: '/demo-food/dal-makhani-bowl.webp',
    stockUnit: 'g',
    standard: 7600,
    variants: [
      { name: 'Half', pricePaise: 25000, consumptionAmount: 200 },
      { name: 'Full', pricePaise: 39000, consumptionAmount: 380 },
    ],
  },
  {
    slug: 'butter-chicken',
    name: 'Butter Chicken',
    category: 'North Indian Mains',
    foodType: 'NON_VEG',
    description: 'Tandoor-roasted chicken folded into a velvety tomato-makhani gravy.',
    image: '/demo-food/butter-chicken-bowl.webp',
    stockUnit: 'g',
    standard: 4500,
    variants: [
      { name: 'Half', pricePaise: 35000, consumptionAmount: 250 },
      { name: 'Full', pricePaise: 60000, consumptionAmount: 450 },
    ],
  },
  {
    slug: 'paneer-lababdar',
    name: 'Paneer Lababdar',
    category: 'North Indian Mains',
    foodType: 'VEG',
    description: 'Soft paneer in a cashew-tomato gravy, finished with kasuri methi.',
    image: '/demo-food/paneer-lababdar-platter.webp',
    stockUnit: 'g',
    standard: 4400,
    variants: [
      { name: 'Half', pricePaise: 31000, consumptionAmount: 220 },
      { name: 'Full', pricePaise: 48000, consumptionAmount: 400 },
    ],
  },
  {
    slug: 'laal-maas',
    name: 'Laal Maas',
    category: 'North Indian Mains',
    foodType: 'NON_VEG',
    description: 'Fiery Mewari mutton curry with Mathania chillies and smoked ghee.',
    image: '/demo-food/laal-maas-curry-bowls.webp',
    stockUnit: 'g',
    standard: 3000,
    variants: [{ name: 'Regular', pricePaise: 54000, consumptionAmount: 300 }],
  },
  {
    slug: 'chole',
    name: 'Amritsari Chole',
    category: 'North Indian Mains',
    foodType: 'VEG',
    description: 'Tea-darkened chickpeas with ginger juliennes and a squeeze of amchur.',
    image: '/demo-food/amritsari-chole-bowl.webp',
    stockUnit: 'g',
    standard: 5600,
    variants: [{ name: 'Regular', pricePaise: 24000, consumptionAmount: 280 }],
  },
  {
    slug: 'butter-naan',
    name: 'Butter Naan',
    category: 'Breads & Biryani',
    foodType: 'VEG',
    description: 'Blistered tandoor naan brushed with white butter.',
    image: '/demo-food/butter-naan-basket.webp',
    stockUnit: 'pcs',
    standard: 48,
    variants: [
      { name: '1 pc', pricePaise: 6000, consumptionAmount: 1 },
      { name: '4 pcs', pricePaise: 21000, consumptionAmount: 4 },
    ],
  },
  {
    slug: 'garlic-naan',
    name: 'Garlic Naan',
    category: 'Breads & Biryani',
    foodType: 'VEG',
    description: 'Hand-stretched naan with roasted garlic and fresh coriander.',
    image: '/demo-food/garlic-naan-plate.webp',
    stockUnit: 'pcs',
    standard: 32,
    variants: [{ name: '1 pc', pricePaise: 8000, consumptionAmount: 1 }],
  },
  {
    slug: 'veg-biryani',
    name: 'Subz Dum Biryani',
    category: 'Breads & Biryani',
    foodType: 'VEG',
    description: 'Seasonal vegetables and basmati sealed under a saffron dough lid, with burani raita.',
    image: '/demo-food/subz-dum-biryani-plate.webp',
    stockUnit: 'g',
    standard: 7000,
    variants: [
      { name: 'Single', pricePaise: 33000, consumptionAmount: 350 },
      { name: 'Family', pricePaise: 60000, consumptionAmount: 700 },
    ],
  },
  {
    slug: 'chicken-biryani',
    name: 'Murgh Dum Biryani',
    category: 'Breads & Biryani',
    foodType: 'NON_VEG',
    description: 'Lucknowi chicken biryani with kewra, fried onions and a side of raita.',
    image: '/demo-food/murgh-dum-biryani-handi.webp',
    stockUnit: 'g',
    standard: 7000,
    variants: [
      { name: 'Single', pricePaise: 39000, consumptionAmount: 350 },
      { name: 'Family', pricePaise: 71000, consumptionAmount: 700 },
    ],
  },
  {
    slug: 'lassi',
    name: 'Sweet Lassi',
    category: 'Sips & Sweets',
    foodType: 'VEG',
    description: 'Thick churned curd with cane sugar and a hint of green cardamom.',
    image: '/demo-food/sweet-lassi-bowl.webp',
    stockUnit: 'ml',
    standard: 6000,
    variants: [
      { name: '300 ml', pricePaise: 11000, consumptionAmount: 300 },
      { name: '500 ml', pricePaise: 17000, consumptionAmount: 500 },
    ],
  },
  {
    slug: 'chaas',
    name: 'Masala Chaas',
    category: 'Sips & Sweets',
    foodType: 'VEG',
    description: 'Spiced buttermilk with roasted cumin and curry leaf.',
    image: '/demo-food/masala-chaas-glass.webp',
    stockUnit: 'ml',
    standard: 5000,
    variants: [{ name: '250 ml', pricePaise: 7000, consumptionAmount: 250 }],
  },
  {
    slug: 'gulab-jamun',
    name: 'Gulab Jamun',
    category: 'Sips & Sweets',
    foodType: 'VEG',
    description: 'Warm milk dumplings soaked in rose-cardamom syrup. Served as two pieces.',
    image: '/demo-food/gulab-jamun-bowl.webp',
    stockUnit: 'pcs',
    standard: 24,
    variants: [{ name: '2 pcs', pricePaise: 13000, consumptionAmount: 2 }],
  },
  {
    slug: 'phirni',
    name: 'Kesar Phirni',
    category: 'Sips & Sweets',
    foodType: 'VEG',
    description: 'Slow-cooked ground rice pudding with saffron and slivered pistachio.',
    image: '/demo-food/kesar-phirni-bowl.webp',
    stockUnit: 'pcs',
    standard: 16,
    variants: [{ name: '1 bowl', pricePaise: 15000, consumptionAmount: 1 }],
  },
];

const TABLE_LABELS = ['Table 1', 'Table 2', 'Table 3', 'Table 4', 'Table 5', 'Table 6', 'Terrace 1', 'Terrace 2'];

// Laal Maas and Tandoori Mushroom are left unsold in the seeded history so the
// "Lowest 3" list demonstrates active dishes with zero sales.
const NEVER_SOLD = new Set(['laal-maas', 'tandoori-mushroom']);
const BASE_UNITS = {
  'paneer-tikka': 11,
  'malai-tikka': 9,
  'dahi-kebab': 8,
  'tandoori-chicken': 7,
  'soya-chaap': 6,
  'dal-makhani': 13,
  'butter-chicken': 14,
  'paneer-lababdar': 10,
  chole: 8,
  'butter-naan': 20,
  'garlic-naan': 12,
  'veg-biryani': 9,
  'chicken-biryani': 11,
  lassi: 13,
  chaas: 9,
  'gulab-jamun': 10,
  phirni: 7,
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function demoOwnerPassword() {
  if (process.env.DEMO_OWNER_PASSWORD && process.env.DEMO_OWNER_PASSWORD.length >= 10) return process.env.DEMO_OWNER_PASSWORD;
  return `Noor-${crypto.randomBytes(6).toString('base64url')}-7`;
}

function businessDateHash(dateStr) {
  let hash = 2166136261;
  for (const char of dateStr) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function formatCredentials({ ownerEmail, ownerPassword }) {
  const lines = [
    'Food QR - local demo credentials',
    `Generated: ${new Date().toISOString()}`,
    '',
    'OWNER WEB APP (http://localhost:5173/owner/login)',
    `  Email:    ${ownerEmail}`,
    `  Password: ${ownerPassword}`,
    '',
    'EMPLOYEE APP (Expo) - demo PINs, change or reset them from the Employees page',
    ...DEMO_STAFF.map((member) => `  ${member.role.padEnd(6)} ${member.employeeCode}  PIN ${member.pin}  (${member.name})`),
    '',
    'These credentials are for local demo data only. Never use them in production.',
    '',
  ];
  return lines.join('\n');
}

function seedSalesHistory(dishes, today) {
  const sold = dishes.filter((dish) => !NEVER_SOLD.has(dish.slug));
  const summaryDocs = [];
  const itemDocs = [];
  for (let offset = 1; offset <= 150; offset += 1) {
    // Full history for the last 30 days; sparser earlier history for longer periods.
    if (offset > 30 && (offset * 5) % 3 !== 0) continue;
    const businessDate = addDays(today, -offset);
    const rnd = mulberry32(businessDateHash(businessDate));
    const weekday = new Date(`${businessDate}T12:00:00Z`).getUTCDay();
    const weekdayFactor = [1.22, 0.82, 0.86, 1.0, 1.08, 1.32, 1.38][weekday];
    const seasonal = 0.86 + rnd() * 0.3;
    let collected = 0;
    let totalUnits = 0;
    for (const dish of sold) {
      const base = BASE_UNITS[dish.slug] || 8;
      const quantity = Math.max(1, Math.round(base * weekdayFactor * seasonal * (0.72 + rnd() * 0.56)));
      const price = dish.variants[0].pricePaise;
      const salesPaise = quantity * price;
      collected += salesPaise;
      totalUnits += quantity;
      itemDocs.push({
        businessDate,
        menuItemId: dish._id,
        itemKey: String(dish._id),
        itemNameSnapshot: dish.name,
        quantitySold: quantity,
        salesPaise,
      });
    }
    // Occasional festival-day spike keeps longer ranges interesting without breaking determinism.
    const upi = Math.floor(collected * 0.52);
    const cash = Math.floor(collected * 0.3);
    const card = Math.floor(collected * 0.14);
    summaryDocs.push({
      businessDate,
      collectedTotalPaise: collected,
      paidOrderCount: Math.max(1, Math.round(totalUnits / 2.6)),
      taxCollectedPaise: 0,
      discountTotalPaise: 0,
      paymentTotals: { UPI: upi, CASH: cash, CARD: card, OTHER: collected - upi - cash - card },
    });
  }
  return { summaryDocs, itemDocs };
}

async function seed() {
  if (env.isProd && process.env.ALLOW_DEMO_SEED_IN_PRODUCTION !== 'true') {
    throw new Error('Refusing to seed demo data in production. Set ALLOW_DEMO_SEED_IN_PRODUCTION=true only on a throwaway demo deployment.');
  }
  if (await Owner.exists({})) {
    return { seeded: false, skipped: true, reason: 'An owner account already exists; demo data was not re-seeded.' };
  }

  const ownerEmail = (process.env.DEMO_OWNER_EMAIL || 'owner@noorbagh.local').toLowerCase();
  const ownerPassword = demoOwnerPassword();
  const owner = await bootstrapOwner({
    name: 'Aarav Mehta',
    email: ownerEmail,
    password: ownerPassword,
    restaurantName: 'Noorbagh Kitchen',
  });
  await updateSettings({
    name: 'Noorbagh Kitchen',
    address: '14, Lodhi Colony Market, New Delhi 110003',
    phone: '+91 98100 24680',
    timezone: 'Asia/Kolkata',
    businessDayStartTime: '00:00',
    allowChefStockControl: true,
    receipt: { askAfterPayment: true },
    voice: { ownerAnnouncementsEnabled: false, rate: 0.92, volume: 1 },
  });
  const settings = await getSettings();

  for (const member of DEMO_STAFF) {
    await createStaff(member);
  }

  const tables = [];
  for (let index = 0; index < TABLE_LABELS.length; index += 1) {
    tables.push(await createTable({ label: TABLE_LABELS[index], sortOrder: index }));
  }
  const tableByLabel = new Map(tables.map((table) => [table.label, table]));

  const categoryByName = new Map();
  for (const category of CATEGORIES) {
    const doc = await MenuCategory.create(category);
    categoryByName.set(category.name, doc);
  }

  const dishBySlug = new Map();
  for (let index = 0; index < DISHES.length; index += 1) {
    const dish = DISHES[index];
    const doc = await MenuItem.create({
      name: dish.name,
      description: dish.description,
      category: categoryByName.get(dish.category)._id,
      foodType: dish.foodType,
      images: [{ secureUrl: dish.image, alt: dish.name, publicId: '', sortOrder: 0 }],
      variants: dish.variants,
      stockUnit: dish.stockUnit,
      standardDailyPreparedQuantity: dish.standard,
      taxRateBps: null,
      taxCategory: '',
      active: true,
      sortOrder: index,
    });
    dishBySlug.set(dish.slug, doc.toObject());
  }

  const today = resolveBusinessDate(settings);
  const { summaryDocs, itemDocs } = seedSalesHistory([...dishBySlug.values()], today);
  await DailySalesSummary.insertMany(summaryDocs);
  await DailyItemSales.insertMany(itemDocs);

  // Today's live tickets go through the real transactional pipeline.
  await ensureDailyPreparation(today, [...dishBySlug.values()]);

  const range = businessDayRange(today, settings.timezone, settings.businessDayStartTime);
  const now = Date.now();
  const elapsedMinutes = Math.max(1, (now - range.start.getTime()) / 60_000);
  const toPast = (wantedMinutesAgo) => {
    const usable = Math.max(0, Math.min(wantedMinutesAgo, elapsedMinutes - 0.5));
    return new Date(now - usable * 60_000);
  };

  const staffDocs = await Staff.find({}).lean();
  const chef = staffDocs.find((member) => member.role === 'CHEF');
  const [waiter, waiter2] = staffDocs.filter((member) => member.role === 'WAITER');
  const chefActor = { id: String(chef._id), role: 'CHEF', name: chef.name };
  const waiterActor = { id: String(waiter._id), role: 'WAITER', name: waiter.name };
  const ownerActor = { _id: owner._id, name: owner.name };

  const line = (slug, variantIndex = 0, quantity = 1, note = '') => ({
    menuItemId: String(dishBySlug.get(slug)._id),
    variantId: String(dishBySlug.get(slug).variants[variantIndex]._id),
    quantity,
    note,
  });
  const actorFor = ({ source, actorName }) => {
    if (source === 'OWNER_MANUAL') return { actorType: 'OWNER', actorId: owner._id, name: owner.name };
    if (source === 'WAITER_MANUAL') {
      const staff = actorName === waiter2.name ? waiter2 : waiter;
      return { actorType: 'STAFF', actorId: staff._id, name: staff.name };
    }
    return { actorType: 'GUEST', actorId: null, name: '' };
  };
  const place = async (source, label, items, { ago = 20, note = '', idempotencyKey, actorName } = {}) => {
    const table = tableByLabel.get(label);
    const { order } = await createOrder({
      table: { id: String(table.id), label: table.label },
      settings,
      source,
      actor: actorFor({ source, actorName }),
      idempotencyKey: idempotencyKey || `demo-${crypto.randomUUID()}`,
      items,
      note,
      now: toPast(ago),
    });
    return order;
  };
  const moveLine = async (order, lineIndex, newState, staff) => {
    const current = await order.constructor.findById(order._id);
    await updateLineStatus({
      orderId: String(current._id),
      lineId: String(current.lines[lineIndex]._id),
      newState,
      staff,
      settings,
    });
    return current.constructor.findById(order._id);
  };
  const serveEveryLine = async (order) => {
    let current = await order.constructor.findById(order._id);
    for (let index = 0; index < current.lines.length; index += 1) {
      if (current.lines[index].state === 'CANCELLED') continue;
      current = await moveLine(current, index, 'PREPARING', chefActor);
      current = await moveLine(current, index, 'READY', chefActor);
      current = await moveLine(current, index, 'SERVED', waiterActor);
    }
    return current;
  };
  const pay = async (order, paymentMethod) => {
    const outcome = await settleSelectedOrders({
      tableId: String(order.table),
      orderIds: [String(order._id)],
      paymentMethod,
      owner: ownerActor,
      settings,
    });
    return outcome;
  };

  // --- Table 1: two settled tickets (paid tickets stay visible in green) ---------
  const t1a = await place('QR_CUSTOMER', 'Table 1', [line('butter-chicken', 1), line('garlic-naan', 0, 2), line('lassi', 0)], { ago: 88, note: 'Less oil, please.' });
  await serveEveryLine(t1a);
  await pay(t1a, 'UPI');

  const t1b = await place('WAITER_MANUAL', 'Table 1', [line('dal-makhani', 0), line('butter-naan', 1)], { ago: 64, actorName: waiter.name });
  await serveEveryLine(t1b);
  await pay(t1b, 'CASH');

  // --- Table 2: two open QR tickets (one mid-kitchen, one fresh) ----------------
  const t2a = await place('QR_CUSTOMER', 'Table 2', [line('paneer-tikka', 0), line('butter-chicken', 0), line('butter-naan', 1)], { ago: 26 });
  await moveLine(t2a, 0, 'PREPARING', chefActor);
  await moveLine(t2a, 0, 'READY', chefActor);
  await moveLine(t2a, 1, 'PREPARING', chefActor);

  await place('QR_CUSTOMER', 'Table 2', [line('gulab-jamun', 0), line('chaas', 0)], { ago: 8 });

  // --- Table 3: waiter ticket with a cancellation before preparation ------------
  const t3 = await place('WAITER_MANUAL', 'Table 3', [line('chicken-biryani', 0), line('chaas', 0, 1, 'No ice')], { ago: 34, actorName: waiter.name });
  await moveLine(t3, 0, 'PREPARING', chefActor);
  await moveLine(t3, 0, 'READY', chefActor);
  const t3Patched = await OrderLoad(t3);
  await editLineQuantity({
    orderId: String(t3Patched._id),
    lineId: String(t3Patched.lines[1]._id),
    newQuantity: 0,
    reason: 'Guest changed their mind',
    staff: waiterActor,
    settings,
  });

  // --- Table 5: settled QR ticket -------------------------------------------------
  const t5 = await place('QR_CUSTOMER', 'Table 5', [line('paneer-lababdar', 1), line('butter-naan', 0, 2), line('gulab-jamun', 0)], { ago: 105 });
  await serveEveryLine(t5);
  await pay(t5, 'CARD');

  // --- Table 6: fresh reception order ---------------------------------------------
  await place('OWNER_MANUAL', 'Table 6', [line('chole', 0), line('butter-naan', 0, 2)], { ago: 5, note: 'One guest is Jain - no onion in the chole if possible.' });

  // --- Table 7: waiter ticket still editable by the floor team -----------------
  await place('WAITER_MANUAL', 'Terrace 1', [line('malai-tikka', 0), line('veg-biryani', 0), line('chaas', 0)], { ago: 12, actorName: waiter2.name });

  const credentials = formatCredentials({ ownerEmail, ownerPassword });
  const credentialsPath = path.join(env.rootDir, 'demo-credentials.local.txt');
  fs.writeFileSync(credentialsPath, credentials, { encoding: 'utf8', mode: 0o600 });

  return {
    seeded: true,
    ownerEmail,
    credentialsPath,
    counts: { categories: CATEGORIES.length, dishes: DISHES.length, tables: TABLE_LABELS.length, staff: DEMO_STAFF.length },
  };
}

async function OrderLoad(order) {
  const { Order } = await import('../models/Order.js');
  return Order.findById(order._id);
}

let seedPromise = null;

/** Seed once per process; safe to call from server start and from the CLI script. */
export function seedDemoData() {
  if (!seedPromise) seedPromise = seed().catch((error) => { seedPromise = null; throw error; });
  return seedPromise;
}

/** Used by the local development server when running on the ephemeral memory database. */
export async function autoSeedIfEmpty() {
  if (await Owner.exists({})) return { seeded: false, skipped: true };
  return seedDemoData();
}

export function printSeedSummary(result) {
  if (!result?.seeded) {
    console.info(`[food-qr] Demo seed skipped: ${result?.reason || 'already seeded'}`);
    return;
  }
  const lines = [
    '',
    '  Demo data is ready - Noorbagh Kitchen',
    '  ------------------------------------------------',
    `  Owner sign-in: ${result.ownerEmail}`,
    `  Credentials saved to: ${result.credentialsPath}`,
    '  (Open that gitignored file for the generated password and staff PINs.)',
    '  Local web: http://localhost:5173  |  API: http://localhost:4000',
    '',
  ];
  console.info(lines.join('\n'));
}
