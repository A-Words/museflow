CREATE TABLE "favorites" (
	"owner" text NOT NULL,
	"item" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "favorites_owner_item_unique" UNIQUE("owner","item")
);
--> statement-breakpoint
CREATE TABLE "studio_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "voice_permissions" (
	"task_id" uuid PRIMARY KEY NOT NULL,
	"source_id" uuid NOT NULL,
	"external_id" text,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_owner_users_id_fk" FOREIGN KEY ("owner") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_permissions" ADD CONSTRAINT "voice_permissions_task_id_generation_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."generation_tasks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_permissions" ADD CONSTRAINT "voice_permissions_source_id_assets_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
INSERT INTO price_rules(tool_name,version,currency,specification,amount,active_from) VALUES
('lyrics.generate',1,'creation','{}',2,now()),
('music.generate',1,'creation','{}',10,now()),
('music.cover',1,'creation','{}',15,now()),
('speech.synthesize',1,'voice','{}',5,now()),
('voice.clone',1,'voice','{}',20,now()) ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO tool_configs(tool_name,version,enabled,input_schema_version,capabilities,provider_kind)
SELECT tool_name,1,true,1,'{}',case when currency='voice' then 'tts' when tool_name='lyrics.generate' then 'text' else 'music' end
FROM price_rules WHERE version=1 ON CONFLICT DO NOTHING;
