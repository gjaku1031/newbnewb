ALTER TABLE `items` ADD `points` integer;--> statement-breakpoint
ALTER TABLE `items` ADD `done_on` text;--> statement-breakpoint
ALTER TABLE `items` ADD `starred` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `items_end_idx` ON `items` (`end_at`);
--> statement-breakpoint
UPDATE `items` SET `description` = coalesce(`description` || char(10, 10), '') || `brief` WHERE `brief` IS NOT NULL AND `brief` <> '';--> statement-breakpoint
UPDATE `items` SET
  `start_at` = substr(coalesce(`start_at`, `created_on`), 1, 10) || ' 00:00:00',
  `end_at` = substr(coalesce(`due`, `end_at`, `start_at`, `created_on`), 1, 10) || ' 23:59:00',
  `all_day` = 1,
  `priority` = CASE WHEN `priority` IN ('P0', 'P1') THEN 'high' WHEN `priority` IN ('P4', 'P5') THEN 'low' ELSE 'mid' END,
  `done_on` = CASE WHEN `status` = 'done' THEN date(`updated_at`, '+9 hours') END,
  `status` = CASE WHEN `status` IN ('doing', 'done') THEN `status` ELSE 'todo' END
WHERE `kind` = 'task';--> statement-breakpoint
UPDATE `items` SET `start_at` = substr(`end_at`, 1, 10) || ' 00:00:00' WHERE `kind` = 'task' AND `start_at` > `end_at`;--> statement-breakpoint
UPDATE `items` SET `priority` = NULL, `status` = NULL WHERE `kind` = 'event';--> statement-breakpoint
DELETE FROM `reschedule_proposals`;
