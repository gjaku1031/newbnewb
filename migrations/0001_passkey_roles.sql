ALTER TABLE `auth_invites` ADD `role` text DEFAULT 'owner' NOT NULL;--> statement-breakpoint
ALTER TABLE `passkeys` ADD `role` text DEFAULT 'owner' NOT NULL;