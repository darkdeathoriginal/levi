CREATE TYPE "public"."deployment_state" AS ENUM('queued', 'building', 'starting', 'ready', 'failed', 'canceled');--> statement-breakpoint
CREATE TYPE "public"."env_target" AS ENUM('production', 'preview');--> statement-breakpoint
CREATE TABLE "build_log_chunks" (
	"deployment_id" text NOT NULL,
	"seq" bigint NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "build_log_chunks_deployment_id_seq_pk" PRIMARY KEY("deployment_id","seq")
);
--> statement-breakpoint
CREATE TABLE "deployments" (
	"id" text PRIMARY KEY NOT NULL,
	"number" bigserial NOT NULL,
	"project_id" uuid NOT NULL,
	"state" "deployment_state" DEFAULT 'queued' NOT NULL,
	"branch" text NOT NULL,
	"commit_sha" text,
	"commit_message" text,
	"image" text,
	"kind" text,
	"env_snapshot" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "deployments_number_unique" UNIQUE("number")
);
--> statement-breakpoint
CREATE TABLE "env_vars" (
	"project_id" uuid NOT NULL,
	"target" "env_target" NOT NULL,
	"name" text NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "env_vars_project_id_target_name_pk" PRIMARY KEY("project_id","target","name")
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"repo_url" text NOT NULL,
	"production_branch" text DEFAULT 'main' NOT NULL,
	"root_dir" text DEFAULT '' NOT NULL,
	"install_command" text,
	"build_command" text,
	"output_dir" text,
	"node_version" text,
	"health_path" text DEFAULT '/' NOT NULL,
	"memory_mb" integer DEFAULT 512 NOT NULL,
	"auto_promote" boolean DEFAULT true NOT NULL,
	"production_deployment_id" text,
	"requested_deployment_id" text,
	"request_error" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "projects_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "build_log_chunks" ADD CONSTRAINT "build_log_chunks_deployment_id_deployments_id_fk" FOREIGN KEY ("deployment_id") REFERENCES "public"."deployments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "env_vars" ADD CONSTRAINT "env_vars_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_production_deployment_id_deployments_id_fk" FOREIGN KEY ("production_deployment_id") REFERENCES "public"."deployments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_requested_deployment_id_deployments_id_fk" FOREIGN KEY ("requested_deployment_id") REFERENCES "public"."deployments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deployments_project" ON "deployments" USING btree ("project_id","number");--> statement-breakpoint
CREATE INDEX "deployments_queue" ON "deployments" USING btree ("number") WHERE "deployments"."state" = 'queued';