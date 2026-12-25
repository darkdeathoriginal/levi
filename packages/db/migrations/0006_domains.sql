CREATE TABLE "domains" (
	"host" text PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"connected_at" timestamp with time zone,
	"problem" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "domains" ADD CONSTRAINT "domains_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "domains_project" ON "domains" USING btree ("project_id");