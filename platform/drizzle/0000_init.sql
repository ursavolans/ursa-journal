CREATE SCHEMA IF NOT EXISTS "journal";
--> statement-breakpoint
CREATE SEQUENCE "journal"."change_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "journal"."attachments" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"seq" bigint NOT NULL,
	"entry_id" text,
	"mime" text NOT NULL,
	"bytes" integer NOT NULL,
	"sha256" text NOT NULL,
	"width" integer,
	"height" integer,
	"uploaded" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal"."collection_items" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"seq" bigint NOT NULL,
	"collection_id" text NOT NULL,
	"entry_id" text NOT NULL,
	"fragment_id" text,
	"sort_key" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal"."collections" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"seq" bigint NOT NULL,
	"name" text NOT NULL,
	"sort_key" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal"."comments" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"seq" bigint NOT NULL,
	"fragment_id" text NOT NULL,
	"written_at" timestamp with time zone NOT NULL,
	"tz" text NOT NULL,
	"text" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal"."conflicts" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"seq" bigint NOT NULL,
	"record_type" text NOT NULL,
	"record_id" text NOT NULL,
	"base_version" integer,
	"server_version" integer NOT NULL,
	"theirs" jsonb NOT NULL,
	"device" text,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "journal"."entries" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"seq" bigint NOT NULL,
	"written_at" timestamp with time zone NOT NULL,
	"tz" text NOT NULL,
	"local_date" text NOT NULL,
	"local_time" text NOT NULL,
	"kind" text,
	"title" text,
	"text" text NOT NULL,
	"doc" jsonb,
	"meta" jsonb
);
--> statement-breakpoint
CREATE TABLE "journal"."entry_topics" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"seq" bigint NOT NULL,
	"entry_id" text NOT NULL,
	"topic_id" text NOT NULL,
	"pos" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal"."fragments" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"seq" bigint NOT NULL,
	"entry_id" text NOT NULL,
	"start" integer NOT NULL,
	"end" integer NOT NULL,
	"quote" text NOT NULL,
	"prefix" text NOT NULL,
	"suffix" text NOT NULL,
	"signs" text[] NOT NULL,
	"color" text,
	"underline" boolean NOT NULL,
	"detached" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal"."links" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"seq" bigint NOT NULL,
	"fragment_id" text NOT NULL,
	"source_entry_id" text NOT NULL,
	"target_entry_id" text NOT NULL,
	"continuation" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal"."mutations" (
	"id" text PRIMARY KEY NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal"."sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"device" text
);
--> statement-breakpoint
CREATE TABLE "journal"."settings" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"seq" bigint NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal"."topics" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"seq" bigint NOT NULL,
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"merged_into" text
);
--> statement-breakpoint
ALTER TABLE "journal"."attachments" ADD CONSTRAINT "attachments_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "journal"."entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal"."collection_items" ADD CONSTRAINT "collection_items_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "journal"."collections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal"."collection_items" ADD CONSTRAINT "collection_items_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "journal"."entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal"."collection_items" ADD CONSTRAINT "collection_items_fragment_id_fragments_id_fk" FOREIGN KEY ("fragment_id") REFERENCES "journal"."fragments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal"."comments" ADD CONSTRAINT "comments_fragment_id_fragments_id_fk" FOREIGN KEY ("fragment_id") REFERENCES "journal"."fragments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal"."entry_topics" ADD CONSTRAINT "entry_topics_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "journal"."entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal"."entry_topics" ADD CONSTRAINT "entry_topics_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "journal"."topics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal"."fragments" ADD CONSTRAINT "fragments_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "journal"."entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal"."links" ADD CONSTRAINT "links_fragment_id_fragments_id_fk" FOREIGN KEY ("fragment_id") REFERENCES "journal"."fragments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal"."links" ADD CONSTRAINT "links_source_entry_id_entries_id_fk" FOREIGN KEY ("source_entry_id") REFERENCES "journal"."entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal"."links" ADD CONSTRAINT "links_target_entry_id_entries_id_fk" FOREIGN KEY ("target_entry_id") REFERENCES "journal"."entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachments_seq" ON "journal"."attachments" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "collection_items_seq" ON "journal"."collection_items" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "collections_seq" ON "journal"."collections" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "comments_seq" ON "journal"."comments" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "comments_fragment" ON "journal"."comments" USING btree ("fragment_id");--> statement-breakpoint
CREATE INDEX "conflicts_seq" ON "journal"."conflicts" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "entries_seq" ON "journal"."entries" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "entries_date" ON "journal"."entries" USING btree ("local_date");--> statement-breakpoint
CREATE INDEX "entry_topics_seq" ON "journal"."entry_topics" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "entry_topics_entry" ON "journal"."entry_topics" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "fragments_seq" ON "journal"."fragments" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "fragments_entry" ON "journal"."fragments" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "links_seq" ON "journal"."links" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "links_target" ON "journal"."links" USING btree ("target_entry_id");--> statement-breakpoint
CREATE INDEX "settings_seq" ON "journal"."settings" USING btree ("seq");--> statement-breakpoint
CREATE UNIQUE INDEX "topics_name_key" ON "journal"."topics" USING btree ("name_key") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX "topics_seq" ON "journal"."topics" USING btree ("seq");