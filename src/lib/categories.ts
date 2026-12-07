export type CategoryType =
  | 'Food & Grocery'
  | 'Clothing & Apparel'
  | 'General Shopping & Electronics'
  | 'Travel & Trips'
  | 'Transport'
  | 'Medical'
  | 'Subscriptions & Utilities'
  | 'Trading & Investments'
  | 'Peer Transfers'
  | 'Bank Charges'
  | 'Income'
  | 'Refund'
  | 'Other'
  | 'Unknown';

export const CATEGORIES: CategoryType[] = [
  'Food & Grocery',
  'Clothing & Apparel',
  'General Shopping & Electronics',
  'Travel & Trips',
  'Transport',
  'Medical',
  'Subscriptions & Utilities',
  'Trading & Investments',
  'Peer Transfers',
  'Bank Charges',
  'Income',
  'Refund',
  'Other',
  'Unknown',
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

/** Color mapping for the app's category enum (includes Transport/Medical/Unknown
 * beyond the 8-swatch palette used on kitchen-sink). */
export const CATEGORY_COLORS: Record<CategoryType, string> = {
  'Food & Grocery': '#e0925a',
  'Clothing & Apparel': '#cc78a6',
  'General Shopping & Electronics': '#cc78a6',
  'Travel & Trips': '#4fa3a5',
  Transport: '#4fa3a5',
  Medical: '#d9706b',
  'Subscriptions & Utilities': '#a0a35a',
  'Trading & Investments': '#6b7fd7',
  'Peer Transfers': '#9a7bd0',
  'Bank Charges': '#d9706b',
  Income: '#059669',
  Refund: '#0ea5e9',
  Other: '#a8a29e',
  Unknown: '#78716c',
};
