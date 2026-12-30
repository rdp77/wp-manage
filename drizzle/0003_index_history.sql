CREATE TABLE `index_history` (
	`site_id` integer NOT NULL,
	`day` text NOT NULL,
	`indexed` integer NOT NULL,
	`total` integer NOT NULL,
	PRIMARY KEY(`site_id`, `day`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
