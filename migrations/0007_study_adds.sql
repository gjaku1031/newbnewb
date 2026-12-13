CREATE TABLE `study_adds` (
	`id` text PRIMARY KEY NOT NULL,
	`who` text NOT NULL,
	`subject` integer,
	`chapter` integer,
	`question_id` text,
	`line` text,
	`line_text` text,
	`text` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `study_adds_note` ON `study_adds` (`who`,`subject`,`chapter`);--> statement-breakpoint
CREATE INDEX `study_adds_question` ON `study_adds` (`who`,`question_id`);