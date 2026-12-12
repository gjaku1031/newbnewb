CREATE TABLE `study_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`who` text NOT NULL,
	`question_id` text NOT NULL,
	`picked` integer NOT NULL,
	`ok` integer NOT NULL,
	`unsure` integer NOT NULL,
	`ms` integer NOT NULL,
	`stage_before` integer,
	`due_before` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `study_chapters` (
	`subject` integer NOT NULL,
	`no` integer NOT NULL,
	`title` text NOT NULL,
	PRIMARY KEY(`subject`, `no`)
);
--> statement-breakpoint
CREATE TABLE `study_memos` (
	`who` text NOT NULL,
	`subject` integer NOT NULL,
	`chapter` integer NOT NULL,
	`line` text NOT NULL,
	`text` text NOT NULL,
	PRIMARY KEY(`who`, `subject`, `chapter`, `line`)
);
--> statement-breakpoint
CREATE TABLE `study_notes` (
	`subject` integer NOT NULL,
	`chapter` integer NOT NULL,
	`body` text NOT NULL,
	PRIMARY KEY(`subject`, `chapter`)
);
--> statement-breakpoint
CREATE TABLE `study_questions` (
	`id` text PRIMARY KEY NOT NULL,
	`subject` integer NOT NULL,
	`chapter` integer NOT NULL,
	`freq` integer NOT NULL,
	`rate` integer NOT NULL,
	`stem` text NOT NULL,
	`box` text,
	`choices` text NOT NULL,
	`answer` integer NOT NULL,
	`explanation` text NOT NULL,
	`detail` text,
	`notices` text DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `study_questions_place` ON `study_questions` (`subject`,`chapter`);--> statement-breakpoint
CREATE TABLE `study_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`who` text NOT NULL,
	`ids` text NOT NULL,
	`orders` text NOT NULL,
	`results` text DEFAULT '[]' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `study_sessions_when` ON `study_sessions` (`who`,`created_at`);--> statement-breakpoint
CREATE TABLE `study_states` (
	`who` text NOT NULL,
	`question_id` text NOT NULL,
	`tries` integer DEFAULT 0 NOT NULL,
	`last_ok` integer,
	`stage` integer,
	`due` text,
	`answer_at` integer,
	`favorite_at` text,
	`reported_at` text,
	PRIMARY KEY(`who`, `question_id`)
);
--> statement-breakpoint
CREATE TABLE `study_subjects` (
	`id` integer PRIMARY KEY NOT NULL,
	`period` integer NOT NULL,
	`title` text NOT NULL
);
