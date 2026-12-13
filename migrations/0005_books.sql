CREATE TABLE `book_pages` (
	`id` integer PRIMARY KEY NOT NULL,
	`printed` text,
	`kind` text NOT NULL,
	`place` text NOT NULL,
	`text` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `books` (
	`id` integer PRIMARY KEY NOT NULL,
	`title` text NOT NULL
);
--> statement-breakpoint
CREATE VIRTUAL TABLE `book_search` USING fts5(title, body, joined, place, content='', contentless_delete=1);
