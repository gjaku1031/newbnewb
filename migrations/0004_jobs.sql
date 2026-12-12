CREATE TABLE `job_runner` (
	`id` integer PRIMARY KEY NOT NULL,
	`seen_at` text NOT NULL,
	`state` text NOT NULL,
	`login_expires_at` text
);
--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`ref` text NOT NULL,
	`input` text NOT NULL,
	`priority` integer NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`run_after` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	`claim` text,
	`lease_until` text,
	`next_input` text,
	`error` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	`finished_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_live` ON `jobs` (`kind`,`ref`) WHERE status in ('queued', 'running');--> statement-breakpoint
CREATE INDEX `jobs_waiting` ON `jobs` (`priority`,`created_at`) WHERE status in ('queued', 'running');--> statement-breakpoint
CREATE INDEX `jobs_ref` ON `jobs` (`kind`,`ref`);