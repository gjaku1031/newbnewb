CREATE TABLE `alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`proposal` text NOT NULL,
	`state` text DEFAULT 'new' NOT NULL,
	`seen` integer DEFAULT false NOT NULL,
	`quote` text NOT NULL,
	`by_role` text NOT NULL,
	`room` text NOT NULL,
	`said_at` text NOT NULL,
	`item_id` text,
	`slug` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `alerts_source_unique` ON `alerts` (`source`);--> statement-breakpoint
CREATE INDEX `alerts_said_idx` ON `alerts` (`said_at`);--> statement-breakpoint
CREATE TABLE `drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`status` text NOT NULL,
	`result` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `kakao_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`synced_at` text,
	`read_at` text,
	`read_count` integer,
	`read_error` text
);
--> statement-breakpoint
CREATE TABLE `notes` (
	`id` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`created_on` text NOT NULL,
	`claude` integer DEFAULT false NOT NULL,
	`by_role` text,
	`quote` text,
	`sort` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `report_sends` (
	`report_id` text NOT NULL,
	`room_id` text NOT NULL,
	`room_name` text NOT NULL,
	`state` text NOT NULL,
	`error` text,
	`sort` integer NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	PRIMARY KEY(`report_id`, `room_id`),
	FOREIGN KEY (`report_id`) REFERENCES `reports`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `reports` (
	`id` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`at` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rooms` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`detail` text NOT NULL,
	`registered` integer DEFAULT false NOT NULL,
	`read_daily` integer DEFAULT false NOT NULL,
	`missing` integer DEFAULT false NOT NULL,
	`fresh` integer DEFAULT false NOT NULL,
	`read_to` text
);
--> statement-breakpoint
ALTER TABLE `items` ADD `guide` text;