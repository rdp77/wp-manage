CREATE TABLE `activities` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`site_id` integer NOT NULL,
	`source` text NOT NULL,
	`action` text NOT NULL,
	`detail` text,
	`error` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `activities_site_id_idx` ON `activities` (`site_id`);--> statement-breakpoint
CREATE TABLE `reports` (
	`site_id` integer NOT NULL,
	`kind` text NOT NULL,
	`data` text,
	`checked_at` integer NOT NULL,
	PRIMARY KEY(`site_id`, `kind`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
