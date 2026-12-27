CREATE TABLE "journal"."mcp_reads" (
	"id" text PRIMARY KEY NOT NULL,
	"token_id" text NOT NULL,
	"tool" text NOT NULL,
	"summary" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal"."mcp_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "mcp_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "journal"."mcp_reads" ADD CONSTRAINT "mcp_reads_token_id_mcp_tokens_id_fk" FOREIGN KEY ("token_id") REFERENCES "journal"."mcp_tokens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mcp_reads_created" ON "journal"."mcp_reads" USING btree ("created_at");