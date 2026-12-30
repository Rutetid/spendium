import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  allCategoryNames,
  baseCategory,
  categoryColor,
  customCategoryGuide,
  customNameProblem,
  setCustomCategories,
  type CustomCategory,
} from '../src/lib/categories';
import { buildAgentSystemPrompt, emptyScope } from '../src/lib/agent-plan';
import { createCustomCategorySchema, updateCustomCategorySchema } from '../src/lib/custom-category-request';
import { bucketOf, CATEGORY_NATURE } from '../src/lib/dashboard';
import { buildPrompt, llmResultSchemaFor } from '../src/lib/llm-categorize';
import { parseRuleRequest, parseRuleUpdate } from '../src/lib/rule-request';
import { parseTransactionPatch } from '../src/lib/transaction-patch';

const pets: CustomCategory = {
  id: 'c1',
  name: 'Pets',
  base: 'Shopping',
  color: '#c77dd6',
  description: 'Supertails, vet visits',
  icon: 'PawPrint',
};
const freelance: CustomCategory = {
  id: 'c2',
  name: 'Freelance',
  base: 'Other Income',
  color: '#5fb88f',
  description: null,
  icon: null,
};

test('baseCategory: built-ins are themselves, customs count like their base, unknown names are Other', () => {
  const list = [pets, freelance];
  assert.equal(baseCategory('Groceries', list), 'Groceries');
  assert.equal(baseCategory('Pets', list), 'Shopping');
  assert.equal(baseCategory('Freelance', list), 'Other Income');
  assert.equal(baseCategory('Gone', list), 'Other');
});

test('bucketOf and nature follow the base of a custom category', () => {
  setCustomCategories([pets, freelance]);
  try {
    assert.equal(bucketOf({ type: 'debit', category: 'Pets' }), 'spent');
    assert.equal(bucketOf({ type: 'credit', category: 'Freelance' }), 'income');
    assert.equal(CATEGORY_NATURE[baseCategory('Pets')], 'discretionary');
    assert.equal(categoryColor('Pets'), '#c77dd6');
  } finally {
    setCustomCategories([]);
  }
  // Without the list loaded (server code), an unknown name is unclassified, as before.
  assert.equal(bucketOf({ type: 'credit', category: 'Freelance' }), 'unclassified');
});

test('customNameProblem: empty, too long, clashes with built-ins or own (case-insensitive)', () => {
  assert.equal(customNameProblem('  ', []), 'Give it a name.');
  assert.match(customNameProblem('x'.repeat(30), []) ?? '', /under 24/);
  assert.equal(customNameProblem('groceries', []), 'That one already exists.');
  assert.equal(customNameProblem('pets', [pets]), 'You already have that one.');
  assert.equal(customNameProblem('Pets', [pets], 'c1'), null, 'renaming to itself is fine');
  assert.equal(customNameProblem('Hostel mess', [pets]), null);
});

test('create/update schemas: base must be a real built-in, empty description is null', () => {
  const made = createCustomCategorySchema.parse({ name: ' Pets ', base: 'Shopping', description: '  ' });
  assert.equal(made.name, 'Pets');
  assert.equal(made.description, null);
  assert.match(made.color, /^#/);
  assert.equal(createCustomCategorySchema.safeParse({ name: 'X', base: 'Own Transfers' }).success, false);
  assert.equal(createCustomCategorySchema.safeParse({ name: 'X', base: 'Unknown' }).success, false);
  assert.equal(createCustomCategorySchema.safeParse({ name: 'X', base: 'Pets' }).success, false);
  assert.equal(updateCustomCategorySchema.safeParse({}).success, false);
  assert.equal(made.icon, null, 'no icon picked wears the base icon');
  assert.equal(createCustomCategorySchema.parse({ name: 'X', base: 'Other', icon: 'PawPrint' }).icon, 'PawPrint');
  assert.equal(createCustomCategorySchema.safeParse({ name: 'X', base: 'Other', icon: 'Skull' }).success, false);
  assert.equal(updateCustomCategorySchema.safeParse({ icon: null }).success, true);
  assert.equal(updateCustomCategorySchema.safeParse({ description: null }).success, true);
});

test('row edits and rules accept a custom name only when it is the user’s', () => {
  const allowed = allCategoryNames([pets]);
  assert.equal(parseTransactionPatch({ id: 'a', category: 'Pets' }, allowed).ok, true);
  assert.equal(parseTransactionPatch({ id: 'a', category: 'Pets' }).ok, false);
  assert.equal(parseRuleRequest({ vendorPattern: 'supertails', category: 'Pets' }, allowed).ok, true);
  assert.equal(parseRuleRequest({ vendorPattern: 'supertails', category: 'Pets' }).ok, false);
  assert.equal(parseRuleRequest({ vendorPattern: 'supertails', category: 'Unknown' }, allowed).ok, false);
  assert.equal(parseRuleUpdate({ category: 'Pets' }, allowed).ok, true);
  assert.equal(parseRuleUpdate({ alternates: ['Pets', 'Gone'] }, allowed).ok, false);
});

test('categoriser: only described custom categories are offered, in prompt and schema', () => {
  const customs = [pets, freelance];
  assert.equal(customCategoryGuide(customs), '- Pets: Supertails, vet visits (use instead of Shopping)');
  const prompt = buildPrompt([{ i: 0, description: 'SUPERTAILS', type: 'debit', amount: 499 }], customs);
  assert.match(prompt, /The user also made their own categories. They take priority/);
  assert.match(prompt, /- Pets: Supertails/);
  assert.doesNotMatch(prompt, /Freelance/);
  const schema = llmResultSchemaFor(customs);
  assert.equal(schema.safeParse({ category: 'Pets', tags: [], confidence: 'high' }).success, true);
  assert.equal(schema.safeParse({ category: 'Freelance', tags: [], confidence: 'high' }).success, false);
  assert.doesNotMatch(buildPrompt([{ i: 0, description: 'X', type: 'debit', amount: 1 }]), /also made/);
});

test('copilot prompt lists every custom category with its base', () => {
  const prompt = buildAgentSystemPrompt({
    rules: [],
    today: '2026-12-31',
    transactionCount: 0,
    scope: emptyScope(),
    customCategories: [pets, freelance],
  });
  assert.match(prompt, /- Pets \(treated as Shopping\): Supertails, vet visits/);
  assert.match(prompt, /- Freelance \(treated as Other Income\)\n/);
});
