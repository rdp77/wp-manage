# WP Manage

A local dashboard for WordPress sites: update WordPress and plugins, see Search Console, SEO and security data, and change site content with AI prompts.

## Getting started

You need Node 24, pnpm, and [Claude Code](https://code.claude.com/docs) 2.1.327 or newer, logged in on the same computer.

```sh
pnpm install
pnpm dev               # open the address Vite prints
```

For daily use without dev mode, run `pnpm build && pnpm start` and open http://localhost:8787.

## Connecting a site

1. In WordPress, create an Application Password under Users > Profile, then fill in the form in this app. This is enough to connect.
2. Install the plugins for the features you want:

| Feature                                   | Plugin on the site                                                                                                                                |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Updates, and editing posts through Prompt | WP Manage Connector (WordPress 6.9 or newer). Download it from the "Add site" page.                                                               |
| Prompt                                    | [MCP Adapter](https://github.com/WordPress/mcp-adapter), or Elementor MCP (Elementor > Elementor MCP in wp-admin). Both use the same MCP address. |
| Search Console                            | WP Manage Connector and [Site Kit by Google](https://wordpress.org/plugins/google-site-kit/)                                                      |
| SEO                                       | WP Manage Connector and [Rank Math](https://wordpress.org/plugins/seo-by-rank-math/), with its setup wizard finished                              |
| Security                                  | WP Manage Connector and [All-In-One Security](https://wordpress.org/plugins/all-in-one-wp-security-and-firewall/)                                 |
| Articles from keywords                    | WP Manage Connector and [Turnau](https://github.com/rdp77/turnau)                                                                                 |
| Articles from YouTube Shorts              | WP Manage Connector and Shortsmith                                                                                                                |

[EMCP Tools](https://github.com/msrbuilds/elementor-mcp) also works, through the "Additional MCP" field.

Search Console, SEO and Security need connector 1.2.0 or newer, Turnau and Shortsmith need 1.3.0, the index status and "Fix SEO" need 1.4.0, "Tidy up content" needs 1.5.0, the Elementor preview needs 1.6.0, and putting back an old plugin version needs 1.7.0, backups need 1.8.0, themes, and turning a plugin that breaks the site off again, need 1.9.0, the page speed, and putting WordPress itself back, need 1.10.0, and suggesting keywords, retrying all failed ones, the calendar of Turnau, plugins from GitHub need 1.11.0, and the "Database" page and most of the pages of Turnau and Shortsmith need 1.12.0. What Turnau 0.6.0 and Shortsmith 0.25.0 added needs 1.14.0. Update to 1.10.0 before you restore a backup: with older versions, a restore that is cut off at its very end can lose files. From 1.6.0 on, update the connector from the "Updates" page of the site, like any other plugin. To update an older one, download it again and upload it in wp-admin under Plugins > Add New > Upload Plugin, then choose "Replace current with uploaded".

## Dashboards

- The main dashboard ("All sites") covers all sites: waiting updates, Google clicks, and the SEO and security score of each site. It also shows the last backup of each site, and warns when a backup failed, an SSL certificate ends within 14 days, or an installed version has known security problems. When the app or this computer was off for more than an hour, it says so for a day. It also has the Claude model setting, and a list of the supported plugins with what this app can do with each.
- The sun or moon at the top right switches between light and dark mode. Until you use it, the app follows your system. Each browser remembers its own choice.
- Each site has its own dashboard with its versions, Search Console and security data, and recent prompts. Click a site to open it. "Updates", "Prompt", "SEO", "Turnau", "Shortsmith", "Database", "Backup" and "Settings" are separate pages in the menu of the site.

The main dashboard shows the stored results of the last check at once, and asks a site again only when they are older than 10 minutes. "Check again" asks all sites now.

"Change history" lists what you changed through this app, what Claude ran through Prompt, and when the site was down. Tools that say they only read are left out. Changes made in wp-admin are not in it. The app keeps the last 1,000 entries of each site.

## Uptime Kuma

This app checks the sites only while it runs. [Uptime Kuma](https://github.com/louislam/uptime-kuma) on a server of your own does it all the time, and can send you notifications. Connect it on the main dashboard:

1. In Uptime Kuma, add a monitor for each site with the same address as here, and make an API key under Settings > API Keys.
2. Enter the address of Uptime Kuma and the key. The dashboards then show the status, the response time and the uptime of each site. A monitor belongs to the site with the same address, with or without `www`. The uptimes need Uptime Kuma 2.

"Warn me when WP Manage is off" works the other way around: this app reports to a push monitor every minute. When that stops, checks and scheduled backups stand still, and Uptime Kuma tells you. Give that monitor a heartbeat interval of at least 180 seconds, so one late report is no alarm.

The app only reads, and uses the `/metrics` and `/api/push` addresses of Uptime Kuma. It does not add or pause monitors: that needs your Uptime Kuma password, over a connection that Uptime Kuma does not support for other programs. So pause a monitor yourself before a long restore. It was tested with Uptime Kuma 1.23.17 and 2.5.14.

## Updates

The "Updates" page of a site updates WordPress, a single plugin or theme, or everything at once. "Update all" updates the plugins first, then the themes, and WordPress last. An update replaces the files of a theme, so changes made in those files are lost. Use a child theme for them.

"Update several sites" on the main dashboard does the same for the sites you select, one after the other. A failure on one site does not stop the others.

After every update the app opens the home page and up to three other pages that worked before. When one of them is broken, it puts the old version of the plugin or theme back, turns off its automatic updates, and checks again. A plugin that breaks the site when you activate it is turned off again in the same way. The sites that still wait are left alone. When this computer goes offline during the check, the app waits up to 10 minutes for the connection before it judges the site.

After an update that went well, "Back to ..." on the same page puts the old version back by hand, for 30 days.

An update of WordPress itself is undone in the same way: before it, the connector copies the files of the present version, and afterwards those copies are deleted. When the app was closed during such an update, it looks at the site when it starts again, and every few minutes until that works, and puts the old version back only if the home page is broken. This needs connector 1.10.0, and room for a second copy of WordPress on the hosting. Without that room, WordPress is not updated.

This needs connector 1.7.0 for plugins. It restores files, not the database, so nothing that visitors or authors added meanwhile is lost. The connector keeps the copies in a closed folder in `wp-content`. During an update it also places a small must-use plugin, `wp-manage-recovery.php`, which can undo the change when WordPress no longer loads, and removes itself within an hour.

Updates run in the server of this app, so you can close the page, but not the app. When the app was closed anyway, the page says at which step.

Only one update, backup or restore runs on a site at a time. Other sites can go on meanwhile, so you can start an update of a second site while the first one runs. Sites that you update together stay reserved until all of them are done. Only one backup or restore runs at once, so an update that needs a backup first waits for its turn.

You can also ask for updates in Prompt, for example "update WordPress and all plugins".

### Plugins from GitHub

[Turnau](https://github.com/rdp77/turnau) and [Shortsmith](https://github.com/rdp77/shortsmith) are not on wordpress.org. The "Updates" page of a site installs them from their latest GitHub release, and updates them like any other plugin, with the same check afterwards. Their own pages show the version too, and can look for an update, install it, and turn on automatic updates. This app downloads the zip of the release and sends it to the site.

Turnau is in a private repository, so it needs a GitHub token. Make a fine-grained token for only that repository, with the permission "Contents: Read-only", and enter it on the main dashboard. It is stored encrypted, like the other passwords, and is never sent to a site. Shortsmith is public and works without a token, but GitHub then allows only 60 requests an hour.

When you turn on "Automatic" for one of them, this app installs a new release by itself, within about an hour and only while it runs. A version that failed is tried again after a day, but not when it broke the site. New releases are looked up once an hour, or at once with "Check for updates".

To add a plugin, list it in `server/github-plugins.ts`. Each release needs a zip with the name of the plugin folder, such as `turnau.zip`.

### Known security problems

Once a day, and after every update, the app looks up the installed versions of WordPress, plugins and themes in the free list of [wpvulnerability.net](https://www.wpvulnerability.net). The "Updates" page shows what it found, how serious it is, and whether an update solves it. That website gets the names of the plugins and themes and the WordPress version, but not the address of the site. Plugins that it does not know, such as custom ones, count as fine.

## Backups

The "Backup" page of a site makes a complete backup: WordPress, themes, plugins, media and the database. It needs connector 1.8.0.

- The connector only reads. This app downloads everything, compresses it, and reads the result back to check it, so the hosting needs no extra room.
- **Compression**: see the table. Images and videos hardly get smaller. Every backup is read back and checked, whatever the method, and backups of all methods stay restorable when you choose another one.
- **Places**: `data/sites` on this computer (or `WP_MANAGE_SITE_BACKUP_DIR`), S3, or both. S3 also means services with the same API, such as Cloudflare R2 or MinIO.
- **Maximum number**: after a good backup, the oldest ones above the limit are deleted, in each place by itself.
- **Schedule**: every day or week, while the app runs. A backup that was missed is made when the app starts again.
- **Before every update**: off at first. When it is on, an update starts only after a good backup. One of less than an hour ago counts too. An update of the connector itself needs none.
- **Encryption**: with a password of your own (AES-256-GCM, the key comes from scrypt). Encrypted files end in `.enc`.

| Compression | Method  | Size    | Time  | Needs on this computer, also to restore                                                       |
| ----------- | ------- | ------- | ----- | --------------------------------------------------------------------------------------------- |
| Maximum     | zstd 19 | 59.2 MB | 40 s  | Nothing                                                                                       |
| Very high   | LZMA2   | 54.7 MB | 101 s | [7-Zip](https://www.7-zip.org), 1.5 GB memory                                                 |
| Smallest    | zpaq 4  | 51.7 MB | 123 s | [zpaq](https://mattmahoney.net/dc/zpaq.html), 1.7 GB memory, disk space for the unpacked site |

The page says when 7-Zip or zpaq is not installed on this computer, and how to install it. Until then you cannot choose that compression, or restore a backup made with it.

Measured with WordPress and six plugins, 312 MB. "Fast" and "High" are zstd 3 and 12. A zpaq backup takes as long to read as to make, and a restore reads it twice.

Left out are caches, the folders of other backup plugins, links, and folders next to WordPress that do not belong to it. Multisite, and a `wp-content` in another place, are not supported. When several sites share a database, a backup holds only the tables of its own site, also when the prefixes look alike, such as `wp_` and `wp_dev_`. This needs connector 1.13.0, which also keeps the text of old sites with a `latin1` database intact. Make a new backup after you install it.

A restore first sends only what differs, next to the present site. Then it swaps files and tables, which closes the site for a moment. When the home page fails afterwards, or the app was closed halfway, the old state comes back; in the second case when the app starts again. When the site cannot be reached then, the app tries it again every few minutes. Files and tables that are not in the backup are removed. `wp-config.php` and the connector stay as they are.

To restore a site that is lost, install WordPress at the same address with the same table prefix, add the connector, and connect it here. Backups are found by that address.

**A backup holds the whole database and `wp-config.php`.** Turn on encryption when it leaves this computer, and never put it in a public bucket. Keep the password outside this app too: without it nobody can restore the backup. After you change it, older backups need the old one again.

## Search Console

The dashboard of a site compares the last 28 complete days with the 28 days before: clicks, impressions, CTR, average position, top queries, and top pages. Prompt can read the same data for other periods.

The connector reads this data through Site Kit, so this app needs no Google login of its own, and the Google token stays in WordPress. Site Kit keeps one Google connection per WordPress user, so connect the site here with the administrator who set up Site Kit.

The connector uses internal classes of Site Kit, because Site Kit's own API does not accept Application Passwords. It was tested with Site Kit 1.194.0. A later Site Kit release could break it; the dashboard then shows the error.

### Index status

"Check index" on the "SEO" page asks Google for every published page whether it is in the index, and why not. It takes about a second per page, and goes on when you close the page. Google allows 2,000 checks a day. A check that fails goes on where it stopped, and by itself only a day later. The last complete result stays visible until the new one is ready.

While the app runs, it also checks every site once a week. The chart shows the result of every complete check.

### Page speed

"Measure speed" on the "SEO" page lets Google PageSpeed Insights open the home page and up to three other pages as a phone, and shows the score, the main numbers, and what helps most. It uses the Google connection of Site Kit, and needs connector 1.10.0. The app also does this once a week.

### Broken links

"Check links" reads all published posts and pages, at most 1,000, and opens every link and image in them once. It needs no plugin. Other websites often refuse programs, so a link to one counts as broken only when the page is gone (404 or 410) or the website no longer exists. Links to this computer or its network are left alone. The app also does this once a week.

## SEO with Rank Math

The "SEO" page of a site shows the score of the last Rank Math site audit, its problems, and the published content with the lowest scores. "Run audit" runs the audit again. As in Rank Math itself, this sends the site address to rankmath.com.

"Fix with Claude" lists the content with a score of 80 or less. Claude writes a title, description and focus keyword for the ones you select. Nothing is saved until you check the texts and press "Save".

### Tidy up content

This page helps when many pages compete for the same search:

- **Tag pages**: gives all tag pages `noindex` and takes them out of the sitemap, or undoes that. Visitors can still open them. It also clears the LiteSpeed cache.
- **Similar posts**: Claude reads the title and the start of every post, and the search data if there is any, and proposes which posts answer the same search. Nothing changes until you press "Merge". The merged posts then become drafts, and their addresses redirect (301) to the main post through the Redirections module of Rank Math. "Restore" publishes a merged post at its old address again.

Merging does not move text. "Complete its content first" opens Prompt with a request to add the missing parts to the main post, which you can read before you send it.

In Prompt, Claude can use the abilities Rank Math offers over MCP (audit, scores, redirections, 404 logs, settings, and more). This app adds a tool that saves the SEO title, meta description, and focus keyword of a post. Rank Math recalculates a post's score only when you open and save the post in its editor.

## Security with All-In-One Security

The dashboard of a site shows the security score, the protections that are off, the locked IP addresses, and the failed logins of the last 7 days. You can unlock an address there or through Prompt. Change the settings themselves in wp-admin.

Keep these three off, because they lock this app out of the site:

- Disable application password
- Disallow unauthorized REST requests (or whitelist the routes `wp`, `wp-manage`, `mcp` and `rankmath`)
- HTTP authentication for the frontend

All-In-One Security has no API, so the connector uses its internal classes. It was tested with version 5.5.1.

## Articles with Turnau and Shortsmith

Each plugin has its own page in the menu of a site. The menu shows it only when the plugin is installed. When it is installed but not active, you can activate it on that page. It shows what the plugin is doing, its limits, and its newest keywords or videos with the articles.

- Turnau: search and filter the keywords, add them to the queue or as ideas with a recipe, change or delete several at once, and start one article, also when a similar one exists. Edit the recipes, read the log, and let a queue that stopped go on.
  - "Suggest" lets the AI of Turnau look for keywords, about a topic or based on the website. It runs in the background and uses AI tokens. Choose the ideas you like and add them.
  - "Retry all failed" puts every failed keyword back in the queue. Fix the cause first: it is shown at each keyword.
  - The calendar shows a month with the posts that went live or are scheduled, and the free publishing times when Turnau schedules its articles. It only shows them. Change a date in wp-admin.
  - "Improve articles" lists published articles that lost clicks or rank just below the top in Google. The AI prepares a new text in the background. Compare it with the old one, then publish or discard it. This needs Turnau 0.6.0 and a Google service account in the settings of Turnau: the connection of Site Kit does not count here.
  - A warning appears when automatic writing is on but WP-Cron has not run for 3 hours. Each keyword shows the AI tokens it used.
- Shortsmith: search and filter the videos, write the articles of one video or of the waiting videos, look for new videos, cancel waiting jobs, and read the log. The menu "..." of a video has the rest: a test without an article, writing without AI, missing languages, writing again with the newest prompt, publishing, scheduling, moving to draft, the transcript, the Polylang language, and whether it is a Short.
  - "Use test result" makes the article of a test run without new AI tokens. "Write anyway" is for a video that was marked as a duplicate. Both need Shortsmith 0.25.0.
  - Before an article that you edited by hand is written again, the app says so. Updating all old articles leaves those out.
  - With Search Console set up in the settings of Shortsmith, each article shows its clicks, impressions and position, and a list shows the articles close to the top.

Prompt can do most of this. Writing runs in the background on the site with WP-Cron and uses the AI key and token budget of the plugin. The settings of the plugin decide whether an article becomes a draft, gets scheduled, or goes live at once. Change those settings in wp-admin.

The connector uses internal classes of both plugins. It was tested with Turnau 0.6.0 and Shortsmith 0.25.0. With older versions, what they lack is hidden. After renaming a class or method in those plugins, check the files `includes/turnau*.php` and `includes/shortsmith*.php` in the connector.

## Cleaning the database

The "Database" page of a site uses the plugin [Advanced Database Cleaner](https://wordpress.org/plugins/advanced-database-cleaner/), version 4 or newer. The menu shows it when the plugin is installed.

- "Cleanup" deletes what WordPress no longer needs, such as old versions of posts, spam and expired transients.
- "Database content" lists tables, options, transients, meta data, post types and cron jobs, to optimize, repair, empty or delete single ones. Values are not shown, because they can hold passwords. Searching needs the premium version of the plugin.
- "Automatic cleanup" is a schedule that the plugin runs on the site itself. It makes no backup.

Before anything is deleted or emptied, this app makes a backup of the database, unless there is one of less than 15 minutes ago. When that fails, nothing is deleted. These backups are on the "Backup" page as "Only database", and count apart from the complete ones. Putting one back also takes back what visitors and authors added since.

What belongs to WordPress itself, and the Application Passwords, cannot be emptied or deleted here, whatever the settings of the plugin say. Prompt can only read this page. The settings, the licence and the scan of the plugin stay in wp-admin.

It was tested with the free version 4.2.0. The premium version has the same addresses, but was not tried. After an update of the plugin, check `includes/database-cleaner.php` in the connector.

## How Prompt works

The server runs the `claude` installed on this computer, with the login and model from `~/.claude/settings.json`. It does not use your Claude Code hooks, plugins, permission rules, or built-in tools. Claude runs with permissions bypassed (like `--dangerously-skip-permissions`), so changes to the site happen at once, without a confirmation. It can only use the tools of the site, not the files or terminal of this computer.

A prompt goes on when you leave the page. Only "Stop" or closing the app stops it.

You can choose a different model for this app on the main dashboard. That choice is stored in the database and overrides `WP_MANAGE_MODEL` in `.env`.

### Designing pages with Elementor

Claude can only build and edit page content when the Atomic Editor of Elementor is on. Turn it on under "Settings" of the site, or ask for it in Prompt. This needs Elementor MCP, but not the connector. Turning it off can break pages that were built with it. Most classic widgets cannot be edited this way.

When Claude changes an Elementor page, a preview appears beside the chat, at desktop or phone width. "Publish" and "Undo" send a prompt that publishes the page or undoes the last request. Changes to a page that is already live stay hidden from visitors until you publish them.

The connector corrects the preview links of Elementor, which otherwise can show an old state and store unpublished changes in the cache of the live page. It was tested with Elementor 4.4.6.

## Monitoring

While the app runs, it opens every site every 5 minutes. The main dashboard shows when a site is down, and the history of the site keeps every outage. When this computer is off or offline, nothing is checked. Twice a day it also reads when the SSL certificate of each site ends.

## Security

- The app has no login and only accepts connections from this computer. Do not expose it to the internet.
- Application Passwords and the S3 key are encrypted in `data/wp-manage.db`. The key is in `~/.config/wp-manage/key` (or `WP_MANAGE_KEY_FILE`), so a copy of the database alone is useless. Someone with access to your user account can read both. If you move the app to another computer, copy the key too, or enter the passwords again.
- Your prompts, and the site content and search data the AI reads, are sent to the service your Claude Code uses.
- A prompt can change, publish, or delete site content, and update WordPress and plugins, right away. Keep backups, and try it on a staging site first.
- An update makes a backup of the site first only when you turn that on. It always keeps the replaced files of a plugin or theme.

## Database

"App data backup" on the main dashboard downloads the database as one SQLite file, and restores such a file. It holds the sites, chats, history and settings of this app, not the content of the sites. For that, see [Backups](#backups). A restore first saves the current data in `data/backups` (or `WP_MANAGE_BACKUP_DIR`), which keeps the last five. Backups of older versions of this app are upgraded. The encryption key is not in the file.

The schema is in `server/schema.ts`. After changing it, run `pnpm db:generate`. Migrations are applied when the server starts.

## Tests

`pnpm test` needs Claude Code, but no account. The tests of the restore script also need PHP with mysqli and an empty MySQL or MariaDB, whose tables they delete. They are skipped without one:

```sh
TEST_DB_HOST=127.0.0.1 TEST_DB_PASSWORD=test pnpm test
```

GitHub runs all of them for every push to `main` and every pull request.
