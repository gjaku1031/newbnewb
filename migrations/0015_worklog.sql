CREATE TABLE `work_log_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`day` text NOT NULL,
	`start` integer NOT NULL,
	`end` integer NOT NULL,
	`text` text NOT NULL,
	`state` text NOT NULL,
	`sort` integer
);
--> statement-breakpoint
CREATE INDEX `work_log_day_idx` ON `work_log_entries` (`day`);--> statement-breakpoint
CREATE TABLE `work_log_profile` (
	`id` integer PRIMARY KEY NOT NULL,
	`writer` text DEFAULT '' NOT NULL,
	`logo` text
);
--> statement-breakpoint
CREATE TABLE `work_log_sends` (
	`id` text PRIMARY KEY NOT NULL,
	`day` text NOT NULL,
	`at` text NOT NULL,
	`text_state` text NOT NULL,
	`file_state` text NOT NULL,
	`error` text,
	`updated_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL
);
