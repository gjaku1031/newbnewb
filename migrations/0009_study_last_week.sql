CREATE TABLE `study_mocks` (
	`who` text NOT NULL,
	`no` integer NOT NULL,
	`period` integer NOT NULL,
	`ids` text NOT NULL,
	`orders` text NOT NULL,
	`picks` text DEFAULT '{}' NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text,
	`correct` integer,
	PRIMARY KEY(`who`, `no`, `period`)
);
--> statement-breakpoint
ALTER TABLE `study_states` ADD `board` integer;