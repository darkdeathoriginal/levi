CREATE TYPE "public"."github_event_kind" AS ENUM('branch', 'pull', 'installation', 'other');--> statement-breakpoint
ALTER TYPE "public"."deployment_state" ADD VALUE 'waiting' BEFORE 'queued';--> statement-breakpoint
CREATE TABLE "github_apps" (
	"server_url" text PRIMARY KEY NOT NULL,
	"app_id" bigint NOT NULL,
	"slug" text NOT NULL,
	"client_id" text NOT NULL,
	"credentials" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "github_events" (
	"id" text PRIMARY KEY NOT NULL,
	"server_url" text NOT NULL,
	"kind" "github_event_kind" NOT NULL,
	"repo_id" bigint,
	"subject" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"handled_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_try_at" timestamp with time zone DEFAULT now() NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "pull_requests" (
	"project_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"title" text NOT NULL,
	"author" text NOT NULL,
	"branch" text NOT NULL,
	"is_fork" boolean NOT NULL,
	"is_open" boolean NOT NULL,
	"comment_id" bigint,
	"comment_body" text,
	CONSTRAINT "pull_requests_project_id_number_pk" PRIMARY KEY("project_id","number")
);
--> statement-breakpoint
ALTER TABLE "deployments" ADD COLUMN "target" "env_target";--> statement-breakpoint
UPDATE "deployments" d SET "target" = (CASE WHEN d."branch" = p."production_branch" THEN 'production' ELSE 'preview' END)::"env_target" FROM "projects" p WHERE p."id" = d."project_id";--> statement-breakpoint
ALTER TABLE "deployments" ALTER COLUMN "target" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "deployments" ADD COLUMN "fork_pull" integer;--> statement-breakpoint
ALTER TABLE "deployments" ADD COLUMN "retired_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deployments" ADD COLUMN "github_deployment_id" bigint;--> statement-breakpoint
ALTER TABLE "deployments" ADD COLUMN "github_state" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "github_repo_id" bigint;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "github_installation_id" bigint;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "github_linked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD CONSTRAINT "pull_requests_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "github_events_open" ON "github_events" USING btree ("received_at") WHERE "github_events"."handled_at" is null;