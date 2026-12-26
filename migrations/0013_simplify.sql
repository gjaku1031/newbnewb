DROP TABLE `briefings`;--> statement-breakpoint
DROP TABLE `caution_tags`;--> statement-breakpoint
DROP TABLE `caution_wiki`;--> statement-breakpoint
DROP TABLE `cautions`;--> statement-breakpoint
DROP TABLE `reschedule_proposals`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_wiki_comments` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`anchor` text,
	`text` text NOT NULL,
	`at` text NOT NULL,
	`status` text NOT NULL,
	`note` text,
	FOREIGN KEY (`slug`) REFERENCES `wiki_pages`(`slug`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_wiki_comments`("id", "slug", "anchor", "text", "at", "status", "note") SELECT "id", "slug", "anchor", "text", "at", "status", "note" FROM `wiki_comments` WHERE "status" IN ('open', 'requested');--> statement-breakpoint
DROP TABLE `wiki_comments`;--> statement-breakpoint
ALTER TABLE `__new_wiki_comments` RENAME TO `wiki_comments`;--> statement-breakpoint
DROP TABLE `wiki_revisions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `items` DROP COLUMN `waiting_for`;--> statement-breakpoint
ALTER TABLE `user_settings` DROP COLUMN `days`;--> statement-breakpoint
ALTER TABLE `wiki_pages` DROP COLUMN `next_review`;--> statement-breakpoint
ALTER TABLE `wiki_pages` DROP COLUMN `interval_days`;--> statement-breakpoint
ALTER TABLE `wiki_pages` DROP COLUMN `review_count`;--> statement-breakpoint
ALTER TABLE `wiki_pages` DROP COLUMN `issues`;