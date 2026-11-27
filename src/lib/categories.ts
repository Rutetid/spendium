export type CategoryType =
  | 'Food & Grocery'
  | 'Clothing & Apparel'
  | 'General Shopping & Electronics'
  | 'Travel & Trips'
  | 'Subscriptions & Utilities'
  | 'Trading & Investments'
  | 'Peer Transfers'
  | 'Bank Charges'
  | 'Other';

export const CATEGORIES: CategoryType[] = [
  'Food & Grocery',
  'Clothing & Apparel',
  'General Shopping & Electronics',
  'Travel & Trips',
  'Subscriptions & Utilities',
  'Trading & Investments',
  'Peer Transfers',
  'Bank Charges',
  'Other',
];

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

/** The spec's 8-color palette mapped onto the app's 9 categories — the two
 * shopping categories share Shopping pink (color never travels alone: every
 * use pairs it with a label). Single source for chart bars, table dots and
 * any category swatch. Lowercase hex (palette contract test). */
export const CATEGORY_COLORS: Record<CategoryType, string> = {
  'Food & Grocery': '#e0925a',
  'Clothing & Apparel': '#cc78a6',
  'General Shopping & Electronics': '#cc78a6',
  'Travel & Trips': '#4fa3a5',
  'Subscriptions & Utilities': '#a0a35a',
  'Trading & Investments': '#6b7fd7',
  'Peer Transfers': '#9a7bd0',
  'Bank Charges': '#d9706b',
  Other: '#a8a29e',
};
