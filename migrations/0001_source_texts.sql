CREATE TABLE `source_texts` (
	`source_id` text NOT NULL,
	`part` integer NOT NULL,
	`text` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')) NOT NULL,
	PRIMARY KEY(`source_id`, `part`)
);
--> statement-breakpoint
INSERT INTO `source_texts` (`source_id`, `part`, `text`) SELECT `id`, 0, `text` FROM `sources` WHERE `text` IS NOT NULL;--> statement-breakpoint
ALTER TABLE `sources` DROP COLUMN `text`;