export type CategoryType =
  // Spending
  | 'Food & Dining'
  | 'Groceries'
  | 'Transport & Fuel'
  | 'Rent'
  | 'Bills & Utilities'
  | 'Shopping'
  | 'Health & Fitness'
  | 'Entertainment'
  | 'Travel'
  | 'Education'
  | 'Family & Gifts'
  | 'Personal Care'
  | 'EMI & Loans'
  | 'Insurance'
  | 'Daily Expenses'
  | 'Fees & Charges'
  | 'Other'
  // Income
  | 'Salary'
  | 'Other Income'
  | 'Refund'
  // Saving
  | 'Investments'
  // Not counted
  | 'Peer Transfers'
  | 'Own Transfers'
  | 'Unknown';

/** Groups for the picker and for prompts, in display order. */
export const CATEGORY_GROUPS: { label: string; categories: CategoryType[] }[] = [
  {
    label: 'Spending',
    categories: [
      'Food & Dining',
      'Groceries',
      'Transport & Fuel',
      'Rent',
      'Bills & Utilities',
      'Shopping',
      'Health & Fitness',
      'Entertainment',
      'Travel',
      'Education',
      'Family & Gifts',
      'Personal Care',
      'EMI & Loans',
      'Insurance',
      'Daily Expenses',
      'Fees & Charges',
      'Other',
    ],
  },
  { label: 'Income', categories: ['Salary', 'Other Income', 'Refund'] },
  { label: 'Investments', categories: ['Investments'] },
  { label: 'Not counted', categories: ['Peer Transfers', 'Own Transfers'] },
  { label: 'Not sorted', categories: ['Unknown'] },
];

export const CATEGORIES: CategoryType[] = CATEGORY_GROUPS.flatMap((g) => g.categories);

export function isCategory(value: unknown): value is CategoryType {
  return typeof value === 'string' && (CATEGORIES as string[]).includes(value);
}

/**
 * What belongs in each category, with Indian examples. One source for the
 * categoriser's prompt and the copilot's, so both sort the same way.
 */
export const CATEGORY_HINTS: Record<CategoryType, string> = {
  'Food & Dining': 'eating out and delivery: Swiggy, Zomato, restaurants, cafes, canteen, mess, chai, snacks',
  Groceries: 'food for home: Blinkit, Zepto, Instamart, BigBasket, DMart, JioMart, kirana stores, milk, vegetables',
  'Transport & Fuel': 'getting around: Uber, Ola, Rapido, autos, metro, bus, petrol/diesel, parking, FASTag, tolls',
  Rent: 'rent for a flat, room, PG or hostel; society maintenance; house help (maid, cook)',
  'Bills & Utilities': 'electricity (BESCOM etc.), water, cooking gas, broadband/Wi-Fi, mobile and DTH recharges',
  Shopping: 'Amazon, Flipkart, Myntra, Ajio, Meesho, clothes, shoes, electronics, home items',
  'Health & Fitness': 'pharmacy, doctors, labs, hospitals, Practo, gym, cult.fit, supplements',
  Entertainment: 'movies, BookMyShow, concerts, gaming, Netflix, Prime, Hotstar, Spotify, YouTube Premium, outings',
  Travel: 'flights, trains (IRCTC), long-distance buses, hotels, MakeMyTrip, outstation trips',
  Education: 'college or school fees, tuition, courses, exam fees, books, stationery',
  'Family & Gifts': 'money sent to family, gifts, weddings and functions, donations, temple offerings',
  'Personal Care': 'salon, haircut, grooming, spa, Urban Company beauty services',
  'EMI & Loans': 'loan EMIs, credit card bill payments, LazyPay, Simpl, Bajaj Finserv, phone or bike EMIs',
  Insurance: 'insurance premiums: LIC, health, term, vehicle',
  'Daily Expenses': 'small everyday payments to individuals (an auto, a snack, a street vendor), up to a few hundred rupees',
  'Fees & Charges': 'bank charges, SMS fees, card fees, penalties, government fees',
  Other: 'a clear spend that fits none of the above',
  Salary: 'salary or stipend from an employer',
  'Other Income': 'interest, dividends, rent received, freelance payments, pocket money from family, cashback',
  Refund: 'money back for something bought (an order refund or reversal)',
  Investments:
    'SIPs, mutual funds, stocks, Groww, Zerodha, FDs, RDs, gold, PPF, NPS, APY; money in when they are redeemed or a fixed deposit (FD/TD/TDR) matures or closes',
  'Peer Transfers': 'money going back and forth with friends or people, not a purchase',
  'Own Transfers': "money moved between the user's own accounts",
  Unknown: 'not enough information to tell',
};

/**
 * Categories the LLM categoriser may pick. Own Transfers (money moved between
 * the user's own accounts) is set only by the transfer-pairing code or the user.
 */
export const LLM_CATEGORIES: CategoryType[] = CATEGORIES.filter((c) => c !== 'Own Transfers');

/** "Food & Dining: eating out…" lines for a prompt. */
export function categoryGuide(categories: readonly CategoryType[] = CATEGORIES): string {
  return categories.map((c) => `- ${c}: ${CATEGORY_HINTS[c]}`).join('\n');
}

/** Categories that are money coming in to the user (the Income bucket). */
export const INCOME_CATEGORIES = new Set<CategoryType>(['Salary', 'Other Income']);

/** UI palette — display colors for category dots, chart segments and thin
 * bars only, never large fills. Defined once here and reused by chart,
 * table, chat and filters. */
export interface CategoryVisual {
  name: string;
  color: string;
}

export const CATEGORY_PALETTE: CategoryVisual[] = [
  { name: 'Housing', color: '#6B7FD7' },
  { name: 'Food', color: '#E0925A' },
  { name: 'Transport', color: '#4FA3A5' },
  { name: 'Shopping', color: '#CC78A6' },
  { name: 'Bills', color: '#A0A35A' },
  { name: 'Health', color: '#D9706B' },
  { name: 'Entertainment', color: '#9A7BD0' },
  { name: 'Other', color: '#A8A29E' },
];

/** One color per category, for dots, chart segments and thin bars.
 */
export const CATEGORY_COLORS: Record<CategoryType, string> = {
  'Food & Dining': '#e0925a',
  Groceries: '#c9a27a',
  'Transport & Fuel': '#4fa3a5',
  Rent: '#6b7fd7',
  'Bills & Utilities': '#a0a35a',
  Shopping: '#cc78a6',
  'Health & Fitness': '#d9706b',
  Entertainment: '#9a7bd0',
  Travel: '#5cb3c9',
  Education: '#7fa86b',
  'Family & Gifts': '#d98fb0',
  'Personal Care': '#c48f6b',
  'EMI & Loans': '#b5838d',
  Insurance: '#8b9bb4',
  'Daily Expenses': '#bfa58a',
  'Fees & Charges': '#a8786f',
  Other: '#a8a29e',
  Salary: '#059669',
  'Other Income': '#34a37a',
  Refund: '#0ea5e9',
  Investments: '#6b8fd7',
  'Peer Transfers': '#9a8fb8',
  'Own Transfers': '#8b9bb4',
  Unknown: '#78716c',
};

/**
 * Small UPI payments at or under this amount that nothing else could place
 * (autos, snacks, odd errands, each to a different person) go to Daily
 * Expenses automatically instead of piling up as unclassified.
 */
export const DAILY_EXPENSE_MAX = 100;

const UPI_RE = /^(?:[A-Za-z]{2,5}:)?UPI/i;

/** A small UPI payment out: the shape Daily Expenses is for. */
export function isSmallUpiDebit(row: { type: string; amount: number; particulars: string }): boolean {
  return row.type === 'debit' && row.amount <= DAILY_EXPENSE_MAX && UPI_RE.test(row.particulars.trim());
}

/* ── Custom categories ────────────────────────────────────────────────── */

/**
 * A category the user made ("Pets", "Hostel mess"). It shows as its own
 * category everywhere, but counts like `base`: same totals bucket, same
 * "how cuttable" nature, same icon. Stored by name in the same text column
 * as built-in categories, so rows and rules need nothing special.
 */
export interface CustomCategory {
  id: string;
  name: string;
  base: CategoryType;
  color: string;
  /** What belongs here, for the AI. Without one, the AI never picks it. */
  description: string | null;
  /** One of CUSTOM_ICON_NAMES; null wears the base's icon. */
  icon: string | null;
}

/** A built-in category or one of the user's own. */
export type CategoryName = CategoryType | (string & {});

/** Free plan: each custom category also adds a line to every AI prompt. */
export const CUSTOM_CATEGORY_LIMIT = 5;
export const CUSTOM_NAME_MAX = 24;

/** Custom categories can't count like these: they're decided by code or are "not decided". */
export const CUSTOM_BASES: CategoryType[] = CATEGORIES.filter(
  (c) => c !== 'Own Transfers' && c !== 'Unknown',
);

/** Icons offered for a custom category (lucide names; components in category-visuals). */
export const CUSTOM_ICON_NAMES = [
  'PawPrint',
  'Cigarette',
  'Coffee',
  'Pizza',
  'Beer',
  'Dumbbell',
  'Pill',
  'Baby',
  'Gamepad2',
  'Music',
  'Film',
  'BookOpen',
  'GraduationCap',
  'Shirt',
  'Scissors',
  'Sparkles',
  'Smartphone',
  'Wifi',
  'Laptop',
  'House',
  'Wrench',
  'Sprout',
  'Car',
  'Bike',
  'Fuel',
  'BusFront',
  'Plane',
  'Gift',
  'HandCoins',
  'PiggyBank',
  'Briefcase',
  'Tag',
] as const;
export type CustomIconName = (typeof CUSTOM_ICON_NAMES)[number];

/** Swatches offered for a new custom category. */
export const CUSTOM_COLORS = ['#e0b45a', '#5fb88f', '#c77dd6', '#e07a7a', '#5a9fe0', '#b0b45a'];

// The signed-in user's custom categories, set by the app store on load (client
// only). Lookups below fall back to built-ins, so server code that never sets
// this behaves exactly as before.
let customs: readonly CustomCategory[] = [];
let customByName = new Map<string, CustomCategory>();

export function setCustomCategories(list: readonly CustomCategory[]): void {
  customs = list;
  customByName = new Map(list.map((c) => [c.name, c]));
}

export function customCategory(name: string | null | undefined): CustomCategory | undefined {
  return name ? customByName.get(name) : undefined;
}

/** The built-in category a name counts like: itself, a custom's base, or Other. */
export function baseCategory(name: CategoryName, list: readonly CustomCategory[] = customs): CategoryType {
  if (isCategory(name)) return name;
  const custom = list === customs ? customByName.get(name) : list.find((c) => c.name === name);
  return custom?.base ?? 'Other';
}

export function categoryColor(name: CategoryName): string {
  return isCategory(name) ? CATEGORY_COLORS[name] : (customByName.get(name)?.color ?? CATEGORY_COLORS.Other);
}

/** Every allowed name for a user: built-ins, then theirs. */
export function allCategoryNames(list: readonly CustomCategory[] = customs): CategoryName[] {
  return [...CATEGORIES, ...list.map((c) => c.name)];
}

/** Prompt lines for custom categories the AI may pick (those with a description). */
export function customCategoryGuide(list: readonly CustomCategory[]): string {
  return list
    .filter((c) => c.description)
    .map((c) => `- ${c.name}: ${c.description} (use instead of ${c.base})`)
    .join('\n');
}

/** Why a proposed custom name can't be used, or null when it's fine. */
export function customNameProblem(name: string, list: readonly CustomCategory[], ignoreId?: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) return 'Give it a name.';
  if (trimmed.length > CUSTOM_NAME_MAX) return `Keep it under ${CUSTOM_NAME_MAX} characters.`;
  const lower = trimmed.toLowerCase();
  if (CATEGORIES.some((c) => c.toLowerCase() === lower)) return 'That one already exists.';
  if (list.some((c) => c.id !== ignoreId && c.name.toLowerCase() === lower)) return 'You already have that one.';
  return null;
}
