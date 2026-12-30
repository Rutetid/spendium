# Spendium

Drop in a bank statement PDF. Spendium sorts every transaction, shows where the money actually went, and lets you correct it by telling the copilot what something is.

**Live:** https://spendium-wheat.vercel.app

It's built for Indian bank statements: UPI, NEFT and IMPS narrations, rupee amounts, day-first dates.

## Your debit total is lying to you

Most banking apps add up everything that left your account. Move ₹18,000 into Groww, pay a friend back for a trip, and it all shows up as spending.

Spendium puts every row in one bucket: income, spent, refund, invested, neutral (peer transfers) or unclassified. Only "spent" is your spending. A debit it can't identify counts as spent until you say otherwise, so the number never looks better than it is.

Every total is summed in code from your rows. A language model never does the maths.

## What happens to a statement

1. The parser finds the transaction table by its header row and works out what each column means. "Withdrawal", "Debit Amount" and "Dr" all land in the debit column, so no single bank's format is hardcoded. Every row is then checked against the running balance. A misread shows up as a row that doesn't add up instead of a quietly wrong total.
2. Account numbers, IFSC codes, phone handles and reference numbers get masked. Anything above the table header (your name, address, account number) is never read into a row at all.
3. Your saved rules run first. Rows they don't match go to the model in one batched call, validated against a Zod schema, and each answer comes back with a confidence. Confident answers are applied. The rest wait in the review queue.
4. The review queue groups uncertain rows by who you paid. Answer once for a vendor and it becomes a rule, so next month's statement sorts those rows on its own.

## The copilot

The chat panel is an agent with seven tools: query transactions, set the conversation's filters, create rules, bulk categorize, apply bulk edits, flag rows for review, and settle transactions. Five of them change data, and every change comes back as a receipt in the chat.

Say "Groww is investing, not spending" and it moves the matching payments to Trading & Investments, saves a rule, and the dashboard updates in place.

I wanted the copilot to remember things without resending the whole chat every turn, so memory is split three ways:

- **Long-term:** your saved rules. They go into the system prompt on every turn, so the copilot already knows what you've taught it.
- **Conversation filters:** the date range and included or excluded categories are kept as structured state and only change through the `set_scope` tool. That's how "exclude trading", then "also exclude peer transfers", then "just food" still works three messages later.
- **Short-term:** the previous exchange plus the rows from the last query, so "mark that one" points at something real. Older history stays on your screen and isn't sent again.

Model calls go through a provider chain, Gemini first, then Groq and OpenRouter by default. If one hits a rate limit or times out, the next one picks up the request.

## Settlements

Dad sends you ₹1,000. You pay the pharmacy ₹600 and a cab ₹300 on his behalf. None of that is your spending or your income.

When a credit matches a set of your recent debits to within ₹1, Spendium suggests a settlement. Confirm it and the covered amounts drop out of your totals. The ₹100 left over stays a credit.

## Privacy

The model gets a cleaned description and whether the money went in or out. It never sees the amount, the date, your balance or your name. Your own table still shows the full original line.

Statement text is deleted 14 days after upload by a daily cron job. Your transactions and totals stay.

## Stack

Next.js 16 (App Router), TypeScript, PostgreSQL with Drizzle, Better Auth, Vercel AI SDK with OpenAI-compatible providers, Zod, pdf.js, Zustand, TanStack Query, Recharts and Tailwind. Deployed on Vercel in the Singapore region.

## Running it locally

You'll need Node 20+, pnpm and a PostgreSQL database.

```bash
pnpm install
cp .env.example .env   # set DATABASE_URL, BETTER_AUTH_SECRET and at least one provider key
pnpm dev               # runs migrations, then starts on http://localhost:3000
```

Each provider is configured with `{NAME}_API_KEY`, plus optional `{NAME}_MODEL` and `{NAME}_BASE_URL`. `PROVIDER_FALLBACK_ORDER` sets the order of the chain, and providers without a key are skipped. `.env.example` lists the ones it knows about.

Only text-based PDFs up to 4 MB are read. Scanned, corrupt or password-protected files get a plain error instead of a guess.

## Tests

```bash
pnpm test
```

148 tests cover parsing, column layouts, rules, the review queue, settlements, the copilot's planning helpers and PII masking. The layout tests read a real statement from `tests/fixtures/`, which is gitignored to keep it private, so they need that file to run.
