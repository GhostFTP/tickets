CREATE TABLE "holidays" (
	"organization_id" uuid NOT NULL,
	"date" date NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	CONSTRAINT "holidays_organization_id_date_pk" PRIMARY KEY("organization_id","date")
);
--> statement-breakpoint
ALTER TABLE "holidays" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sla_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"area_id" uuid,
	"priority" "ticket_priority" NOT NULL,
	"response_minutes" integer,
	"resolution_minutes" integer,
	CONSTRAINT "sla_policies_unique" UNIQUE NULLS NOT DISTINCT("organization_id","area_id","priority"),
	CONSTRAINT "sla_policies_positive" CHECK ("sla_policies"."response_minutes" > 0 and "sla_policies"."resolution_minutes" > 0)
);
--> statement-breakpoint
ALTER TABLE "sla_policies" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sla_settings" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"time_zone" text DEFAULT 'America/Mexico_City' NOT NULL,
	"always_open" boolean DEFAULT false NOT NULL,
	"work_days" integer[] DEFAULT '{1,2,3,4,5}' NOT NULL,
	"opens_at" integer DEFAULT 540 NOT NULL,
	"closes_at" integer DEFAULT 1080 NOT NULL,
	"warn_minutes" integer DEFAULT 60 NOT NULL,
	CONSTRAINT "sla_settings_hours" CHECK ("sla_settings"."opens_at" >= 0 and "sla_settings"."closes_at" <= 1440 and "sla_settings"."opens_at" < "sla_settings"."closes_at"),
	CONSTRAINT "sla_settings_days" CHECK (cardinality("sla_settings"."work_days") > 0 and "sla_settings"."work_days" <@ '{1,2,3,4,5,6,7}'::int[]),
	CONSTRAINT "sla_settings_warn" CHECK ("sla_settings"."warn_minutes" >= 0)
);
--> statement-breakpoint
ALTER TABLE "sla_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_sla" (
	"ticket_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"schedule" jsonb NOT NULL,
	"response_target" integer,
	"resolution_target" integer,
	"used_seconds" integer DEFAULT 0 NOT NULL,
	"running_since" timestamp with time zone,
	"response_due_at" timestamp with time zone,
	"resolution_due_at" timestamp with time zone,
	"warn_at" timestamp with time zone,
	"responded_at" timestamp with time zone,
	"response_used" integer,
	"response_alerted_at" timestamp with time zone,
	"warned_at" timestamp with time zone,
	"breach_alerted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "ticket_sla" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "email_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient" text NOT NULL,
	"subject" text NOT NULL,
	"text_body" text NOT NULL,
	"html_body" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "email_outbox_status" CHECK ("email_outbox"."status" in ('pending', 'sent', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "email_outbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sla_policies" ADD CONSTRAINT "sla_policies_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sla_policies" ADD CONSTRAINT "sla_policies_area_fk" FOREIGN KEY ("area_id","organization_id") REFERENCES "public"."areas"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sla_settings" ADD CONSTRAINT "sla_settings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_sla" ADD CONSTRAINT "ticket_sla_ticket_fk" FOREIGN KEY ("ticket_id","organization_id") REFERENCES "public"."tickets"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ticket_sla_running_idx" ON "ticket_sla" USING btree ("resolution_due_at") WHERE "ticket_sla"."running_since" is not null;--> statement-breakpoint
CREATE INDEX "email_outbox_pending_idx" ON "email_outbox" USING btree ("next_attempt_at") WHERE "email_outbox"."status" = 'pending';