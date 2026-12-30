import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { and, isNotNull } from 'drizzle-orm';
import type { CategoryName, CategoryType } from '../../lib/categories';
import { user } from './auth';

export type TransactionType = 'debit' | 'credit';
export type RuleDirection = 'any' | 'debit' | 'credit';
export type RuleMode = 'categorize' | 'ask';
/** Who decided a row's category: the categoriser, a rule, or the user by hand.
 * Vendor-wide answers never overwrite a 'you' row. */
export type CategorySource = 'auto' | 'rule' | 'you';

/**
 * A bank account the user uploads statements for. Only the bank (IFSC
 * prefix) and the last 4 digits of the account number are ever stored,
 * read from the statement's top section just before the privacy cut.
 */
export const accounts = pgTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    bankCode: text('bank_code'),
    last4: text('last4'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('accounts_user_id_idx').on(table.userId),
    uniqueIndex('accounts_user_bank_last4_idx')
      .on(table.userId, table.bankCode, table.last4)
      .where(and(isNotNull(table.bankCode), isNotNull(table.last4))!),
  ],
);

export const statements = pgTable(
  'statements',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    rawTextExpiresAt: timestamp('raw_text_expires_at', {
      withTimezone: true,
    }).notNull(),
    rawText: text('raw_text'),
    fileName: text('file_name'),
    /** First and last row date (YYYY-MM-DD). */
    periodStart: text('period_start'),
    periodEnd: text('period_end'),
    /** From the balance walk; used to spot a missing statement between two. */
    openingBalance: doublePrecision('opening_balance'),
    closingBalance: doublePrecision('closing_balance'),
  },
  (table) => [index('statements_account_id_idx').on(table.accountId)],
);

/**
 * Money passed through the user: a credit (Dad sends ₹900) and the debits it
 * covered (₹900 to the pharmacy). Rows in a settlement count as neither
 * spending nor income; any uncovered remainder still counts. See
 * lib/settlements.
 */
export const settlements = pgTable(
  'settlements',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('settlements_user_id_idx').on(table.userId)],
);

export const transactions = pgTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    statementId: text('statement_id')
      .notNull()
      .references(() => statements.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Copied from the statement so the client can filter without a join. */
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    /** 1-based PDF page the row was read from. */
    sourcePage: integer('source_page'),
    date: text('date').notNull(),
    particulars: text('particulars').notNull(),
    amount: doublePrecision('amount').notNull(),
    type: text('type').$type<TransactionType>().notNull(),
    category: text('category').$type<CategoryName | null>(),
    categorySource: text('category_source').$type<CategorySource>().notNull().default('auto'),
    tags: text('tags').array().notNull().default([]),
    isClarificationNeeded: boolean('is_clarification_needed')
      .notNull()
      .default(false),
    userNotes: text('user_notes'),
    sortOrder: doublePrecision('sort_order'),
    settlementId: text('settlement_id').references(() => settlements.id, {
      onDelete: 'set null',
    }),
    /** Of this payment out, how much someone owes the user back ("Unsettled").
     * Not the user's spending; a later credit can settle it. See lib/settlements. */
    owedAmount: doublePrecision('owed_amount'),
    /** Shared by the debit and credit of a move between the user's own accounts. */
    transferId: text('transfer_id'),
    /** Identity within an account, for skipping rows already imported. See lib/dedupe. */
    dedupeKey: text('dedupe_key'),
  },
  (table) => [
    index('transactions_user_id_date_idx').on(table.userId, table.date),
    index('transactions_statement_id_idx').on(table.statementId),
    index('transactions_settlement_id_idx').on(table.settlementId),
    index('transactions_transfer_id_idx').on(table.transferId),
    index('transactions_account_dedupe_idx').on(table.accountId, table.dedupeKey),
  ],
);

export const rules = pgTable(
  'rules',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    vendorPattern: text('vendor_pattern').notNull(),
    category: text('category').$type<CategoryName>().notNull(),
    tags: text('tags').array().notNull().default([]),
    confidence: doublePrecision('confidence').notNull().default(1),
    alternates: text('alternates').array().notNull().default([]),
    /** Which way the money moves for the rule to apply. */
    direction: text('direction').$type<RuleDirection>().notNull().default('any'),
    /** 'ask': suggest the category but always flag the row for the user. */
    mode: text('mode').$type<RuleMode>().notNull().default('categorize'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('rules_user_id_idx').on(table.userId)],
);

/**
 * A category the user made. Rows and rules store it by name, like built-in
 * categories; it counts like `base` (see lib/categories CustomCategory).
 */
export const customCategories = pgTable(
  'custom_categories',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    base: text('base').$type<CategoryType>().notNull(),
    color: text('color').notNull(),
    description: text('description'),
    icon: text('icon'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('custom_categories_user_name_idx').on(table.userId, table.name)],
);

export const accountsRelations = relations(accounts, ({ one, many }) => ({
  user: one(user, { fields: [accounts.userId], references: [user.id] }),
  statements: many(statements),
}));

export const statementsRelations = relations(statements, ({ one, many }) => ({
  user: one(user, { fields: [statements.userId], references: [user.id] }),
  account: one(accounts, { fields: [statements.accountId], references: [accounts.id] }),
  transactions: many(transactions),
}));

export const transactionsRelations = relations(transactions, ({ one }) => ({
  statement: one(statements, {
    fields: [transactions.statementId],
    references: [statements.id],
  }),
  user: one(user, { fields: [transactions.userId], references: [user.id] }),
}));

export type Account = typeof accounts.$inferSelect;
export type Statement = typeof statements.$inferSelect;
export type NewStatement = typeof statements.$inferInsert;
export type Transaction = typeof transactions.$inferSelect;
export type NewTransaction = typeof transactions.$inferInsert;
export type Rule = typeof rules.$inferSelect;
export type Settlement = typeof settlements.$inferSelect;
export type NewRule = typeof rules.$inferInsert;
export type CustomCategoryRow = typeof customCategories.$inferSelect;
