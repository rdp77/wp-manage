DELETE FROM `settings` WHERE `key` IN ('telegram', 'telegram_error');--> statement-breakpoint
DELETE FROM `reports` WHERE `kind` = 'news';
