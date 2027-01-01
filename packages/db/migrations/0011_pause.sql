ALTER TABLE "deployments" ADD COLUMN "paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "pause" text DEFAULT 'previews' NOT NULL;