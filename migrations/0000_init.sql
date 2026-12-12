CREATE TABLE `auth_challenges` (
	`id` text PRIMARY KEY NOT NULL,
	`challenge` text NOT NULL,
	`purpose` text NOT NULL,
	`expires_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `auth_challenges_expires` ON `auth_challenges` (`expires_at`);--> statement-breakpoint
CREATE TABLE `auth_invites` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	`expires_at` text NOT NULL,
	`used_at` text,
	`claim` text
);
--> statement-breakpoint
CREATE TABLE `auth_sessions` (
	`id_hash` text PRIMARY KEY NOT NULL,
	`passkey_id` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	`expires_at` text NOT NULL,
	FOREIGN KEY (`passkey_id`) REFERENCES `passkeys`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `auth_sessions_expires` ON `auth_sessions` (`expires_at`);--> statement-breakpoint
CREATE TABLE `briefings` (
	`kind` text NOT NULL,
	`date` text NOT NULL,
	`generated_at` text NOT NULL,
	`payload` text NOT NULL,
	PRIMARY KEY(`kind`, `date`)
);
--> statement-breakpoint
CREATE TABLE `caution_tags` (
	`caution_id` text NOT NULL,
	`tag_id` text NOT NULL,
	`sort` integer NOT NULL,
	PRIMARY KEY(`caution_id`, `tag_id`),
	FOREIGN KEY (`caution_id`) REFERENCES `cautions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `caution_wiki` (
	`caution_id` text NOT NULL,
	`slug` text NOT NULL,
	`sort` integer NOT NULL,
	PRIMARY KEY(`caution_id`, `slug`),
	FOREIGN KEY (`caution_id`) REFERENCES `cautions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`slug`) REFERENCES `wiki_pages`(`slug`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `cautions` (
	`id` text PRIMARY KEY NOT NULL,
	`point` text NOT NULL,
	`wrong` text,
	`by_role` text,
	`source_kind` text NOT NULL,
	`source_id` text,
	`created_on` text NOT NULL,
	`next_review` text NOT NULL,
	`interval_days` integer NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `item_sub_items` (
	`item_id` text NOT NULL,
	`id` text NOT NULL,
	`title` text NOT NULL,
	`done` integer DEFAULT false NOT NULL,
	`sort` integer NOT NULL,
	PRIMARY KEY(`item_id`, `id`),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `item_tags` (
	`item_id` text NOT NULL,
	`tag_id` text NOT NULL,
	`sort` integer NOT NULL,
	PRIMARY KEY(`item_id`, `tag_id`),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `item_wiki_refs` (
	`item_id` text NOT NULL,
	`slug` text NOT NULL,
	`sort` integer NOT NULL,
	PRIMARY KEY(`item_id`, `slug`),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`slug`) REFERENCES `wiki_pages`(`slug`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `items` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`kind` text NOT NULL,
	`start_at` text,
	`end_at` text,
	`all_day` integer DEFAULT false NOT NULL,
	`due` text,
	`priority` text,
	`status` text,
	`from_text` text,
	`description` text,
	`location` text,
	`waiting_for` text,
	`brief` text,
	`created_on` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `items_start_idx` ON `items` (`start_at`);--> statement-breakpoint
CREATE INDEX `items_due_idx` ON `items` (`due`);--> statement-breakpoint
CREATE TABLE `memos` (
	`id` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`at` text NOT NULL,
	`status` text NOT NULL,
	`result` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `oauth_clients` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`redirect_uris` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `oauth_codes` (
	`code_hash` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`redirect_uri` text NOT NULL,
	`code_challenge` text NOT NULL,
	`scope` text,
	`resource` text,
	`expires_at` text NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `oauth_clients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `oauth_tokens` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`grant_id` text NOT NULL,
	`client_id` text NOT NULL,
	`scope` text,
	`resource` text,
	`expires_at` text NOT NULL,
	`last_used_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `oauth_clients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `oauth_tokens_grant` ON `oauth_tokens` (`grant_id`);--> statement-breakpoint
CREATE INDEX `oauth_tokens_expires` ON `oauth_tokens` (`expires_at`);--> statement-breakpoint
CREATE TABLE `passkeys` (
	`id` text PRIMARY KEY NOT NULL,
	`public_key` text NOT NULL,
	`counter` integer DEFAULT 0 NOT NULL,
	`transports` text,
	`device_type` text NOT NULL,
	`backed_up` integer NOT NULL,
	`name` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	`last_used_at` text
);
--> statement-breakpoint
CREATE TABLE `people` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`role` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `questions` (
	`id` text PRIMARY KEY NOT NULL,
	`asked_at` text NOT NULL,
	`question` text NOT NULL,
	`verdict` text NOT NULL,
	`confidence` real NOT NULL,
	`rationale` text NOT NULL,
	`answer` text,
	`citations` text NOT NULL,
	`missing` text NOT NULL,
	`status` text NOT NULL,
	`item_id` text,
	`feedback` text,
	`model_id` text NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `reschedule_proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`at` text NOT NULL,
	`summary` text NOT NULL,
	`items` text NOT NULL,
	`applied_at` text
);
--> statement-breakpoint
CREATE TABLE `scheduled_runs` (
	`job` text NOT NULL,
	`run_date` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	`finished_at` text,
	`error` text,
	PRIMARY KEY(`job`, `run_date`)
);
--> statement-breakpoint
CREATE TABLE `sources` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`type` text NOT NULL,
	`file_type` text NOT NULL,
	`added_on` text NOT NULL,
	`object_key` text,
	`content_type` text,
	`size_bytes` integer,
	`sha256` text,
	`author` text,
	`text` text,
	`wiki_status` text,
	`wiki_result` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sources_object_key_unique` ON `sources` (`object_key`);--> statement-breakpoint
CREATE TABLE `tags` (
	`id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`color` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `user_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`morning_time` text DEFAULT '08:00' NOT NULL,
	`days` text NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `wiki_comments` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`anchor` text,
	`text` text NOT NULL,
	`at` text NOT NULL,
	`status` text NOT NULL,
	`revision_id` text,
	`note` text,
	FOREIGN KEY (`slug`) REFERENCES `wiki_pages`(`slug`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`revision_id`) REFERENCES `wiki_revisions`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `wiki_links` (
	`from_slug` text NOT NULL,
	`to_slug` text NOT NULL,
	`sort` integer NOT NULL,
	PRIMARY KEY(`from_slug`, `to_slug`),
	FOREIGN KEY (`from_slug`) REFERENCES `wiki_pages`(`slug`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `wiki_page_sources` (
	`slug` text NOT NULL,
	`source_id` text NOT NULL,
	`sort` integer NOT NULL,
	PRIMARY KEY(`slug`, `source_id`),
	FOREIGN KEY (`slug`) REFERENCES `wiki_pages`(`slug`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `wiki_pages` (
	`slug` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`category` text NOT NULL,
	`summary` text NOT NULL,
	`body` text NOT NULL,
	`created_on` text NOT NULL,
	`updated_on` text NOT NULL,
	`next_review` text NOT NULL,
	`interval_days` integer NOT NULL,
	`review_count` integer DEFAULT 0 NOT NULL,
	`issues` text,
	`internal_notes` text,
	`updated_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `wiki_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`version` integer NOT NULL,
	`at` text NOT NULL,
	`author` text NOT NULL,
	`status` text NOT NULL,
	`message` text NOT NULL,
	`before` text NOT NULL,
	`after` text NOT NULL,
	`conflicts` text NOT NULL,
	`comment_ids` text,
	`edits` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	FOREIGN KEY (`slug`) REFERENCES `wiki_pages`(`slug`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wiki_revisions_slug_version` ON `wiki_revisions` (`slug`,`version`);--> statement-breakpoint
CREATE INDEX `wiki_revisions_status_idx` ON `wiki_revisions` (`status`);