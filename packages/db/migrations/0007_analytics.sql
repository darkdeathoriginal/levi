CREATE TABLE "page_views" (
	"project_id" uuid NOT NULL,
	"id" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seconds" integer DEFAULT 0 NOT NULL,
	"visitor" text NOT NULL,
	"path" text NOT NULL,
	"source" text,
	"country" text,
	"browser" text NOT NULL,
	"system" text NOT NULL,
	"device" text NOT NULL,
	CONSTRAINT "page_views_project_id_id_pk" PRIMARY KEY("project_id","id")
);
--> statement-breakpoint
CREATE TABLE "visitor_keys" (
	"day" date PRIMARY KEY NOT NULL,
	"key" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "analytics" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "page_views" ADD CONSTRAINT "page_views_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_views_project" ON "page_views" USING btree ("project_id","at");--> statement-breakpoint
CREATE INDEX "page_views_at" ON "page_views" USING btree ("at");