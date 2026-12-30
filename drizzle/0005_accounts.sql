CREATE TABLE "accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"bank_code" text,
	"last4" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "statements" ADD COLUMN "account_id" text;--> statement-breakpoint
ALTER TABLE "statements" ADD COLUMN "file_name" text;--> statement-breakpoint
ALTER TABLE "statements" ADD COLUMN "period_start" text;--> statement-breakpoint
ALTER TABLE "statements" ADD COLUMN "period_end" text;--> statement-breakpoint
ALTER TABLE "statements" ADD COLUMN "opening_balance" double precision;--> statement-breakpoint
ALTER TABLE "statements" ADD COLUMN "closing_balance" double precision;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "account_id" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "source_page" integer;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "transfer_id" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "dedupe_key" text;--> statement-breakpoint
-- Backfill: one "My account" per user who already has statements; every
-- existing statement and transaction joins it. Users rename or split later.
INSERT INTO "accounts" ("id", "user_id", "name")
SELECT gen_random_uuid()::text, u."user_id", 'My account'
FROM (SELECT DISTINCT "user_id" FROM "statements") u;--> statement-breakpoint
UPDATE "statements" s SET "account_id" = a."id"
FROM "accounts" a WHERE a."user_id" = s."user_id";--> statement-breakpoint
UPDATE "transactions" t SET "account_id" = s."account_id"
FROM "statements" s WHERE s."id" = t."statement_id";--> statement-breakpoint
UPDATE "statements" s SET "period_start" = r."first", "period_end" = r."last"
FROM (SELECT "statement_id", min("date") AS "first", max("date") AS "last"
      FROM "transactions" GROUP BY "statement_id") r
WHERE r."statement_id" = s."id";--> statement-breakpoint
ALTER TABLE "statements" ALTER COLUMN "account_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ALTER COLUMN "account_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_user_id_idx" ON "accounts" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_user_bank_last4_idx" ON "accounts" USING btree ("user_id","bank_code","last4") WHERE ("accounts"."bank_code" is not null and "accounts"."last4" is not null);--> statement-breakpoint
ALTER TABLE "statements" ADD CONSTRAINT "statements_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "statements_account_id_idx" ON "statements" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "transactions_transfer_id_idx" ON "transactions" USING btree ("transfer_id");--> statement-breakpoint
CREATE INDEX "transactions_account_dedupe_idx" ON "transactions" USING btree ("account_id","dedupe_key");