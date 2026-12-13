CREATE TABLE `study_learned` (
	`who` text NOT NULL,
	`line` text NOT NULL,
	`at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	PRIMARY KEY(`who`, `line`)
);
--> statement-breakpoint
CREATE TABLE `study_plans` (
	`who` text PRIMARY KEY NOT NULL,
	`started_on` text NOT NULL,
	`round` integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `study_steps` (
	`who` text NOT NULL,
	`subject` integer NOT NULL,
	`chapter` integer NOT NULL,
	`note_on` text,
	`quiz_on` text,
	PRIMARY KEY(`who`, `subject`, `chapter`)
);
--> statement-breakpoint
ALTER TABLE `study_attempts` ADD `streak` integer;--> statement-breakpoint
ALTER TABLE `study_sessions` ADD `step` text;--> statement-breakpoint
ALTER TABLE `study_states` ADD `round` integer;--> statement-breakpoint
ALTER TABLE `study_states` ADD `round_on` text;--> statement-breakpoint
ALTER TABLE `study_states` ADD `streak` integer;--> statement-breakpoint
ALTER TABLE `study_states` ADD `answered_at` text;