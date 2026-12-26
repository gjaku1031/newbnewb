CREATE TABLE `study_book_parts` (
	`book` text NOT NULL,
	`part` integer NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	`text` text NOT NULL,
	PRIMARY KEY(`book`, `part`)
);
--> statement-breakpoint
CREATE TABLE `study_book_places` (
	`who` text NOT NULL,
	`book` text NOT NULL,
	`block` integer NOT NULL,
	`percent` integer NOT NULL,
	`at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	PRIMARY KEY(`who`, `book`)
);
--> statement-breakpoint
CREATE TABLE `study_books` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`parts` integer NOT NULL,
	`added_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `study_exams` (
	`no` integer PRIMARY KEY NOT NULL,
	`title` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `study_exams_title_unique` ON `study_exams` (`title`);--> statement-breakpoint
ALTER TABLE `study_questions` ADD `figures` text;