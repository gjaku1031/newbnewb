DROP INDEX `items_due_idx`;--> statement-breakpoint
ALTER TABLE `items` DROP COLUMN `due`;--> statement-breakpoint
ALTER TABLE `items` DROP COLUMN `brief`;