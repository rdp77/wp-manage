# WP Manage

A local dashboard for WordPress sites: update WordPress and plugins, see Search Console, SEO and security data, and change site content with AI prompts.

The interface is in Indonesian.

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
| Updates, and editing posts through Prompt | WP Manage Connector (WordPress 6.9 or newer). Download it from the "Tambah situs" page.                                                           |
| Prompt                                    | [MCP Adapter](https://github.com/WordPress/mcp-adapter), or Elementor MCP (Elementor > Elementor MCP in wp-admin). Both use the same MCP address. |
| Search Console                            | WP Manage Connector and [Site Kit by Google](https://wordpress.org/plugins/google-site-kit/)                                                      |
| SEO                                       | WP Manage Connector and [Rank Math](https://wordpress.org/plugins/seo-by-rank-math/), with its setup wizard finished                              |
| Security                                  | WP Manage Connector and [All-In-One Security](https://wordpress.org/plugins/all-in-one-wp-security-and-firewall/)                                 |

[EMCP Tools](https://github.com/msrbuilds/elementor-mcp) also works, through the "MCP tambahan" field.

Search Console, SEO and Security need connector 1.2.0 or newer. To update it, download it again and upload it in wp-admin under Plugins > Add New > Upload Plugin, then choose "Replace current with uploaded".

## Updates

The "Situs" page of a site updates WordPress, a single plugin, or everything at once. "Update semua" updates the plugins first and WordPress last.

You can also ask for updates in Prompt, for example "update WordPress and all plugins".

## Search Console

The dashboard compares the last 28 complete days with the 28 days before: clicks, impressions, CTR, average position, top queries, and top pages. Prompt can read the same data for other periods.

The connector reads this data through Site Kit, so this app needs no Google login of its own, and the Google token stays in WordPress. Site Kit keeps one Google connection per WordPress user, so connect the site here with the administrator who set up Site Kit.

The connector uses internal classes of Site Kit, because Site Kit's own API does not accept Application Passwords. It was tested with Site Kit 1.194.0. A later Site Kit release could break it; the dashboard then shows the error.

## SEO with Rank Math

The site page shows the score of the last Rank Math site audit, its problems, and the published content with the lowest scores. "Jalankan audit" runs the audit again. As in Rank Math itself, this sends the site address to rankmath.com.

In Prompt, Claude can use the abilities Rank Math offers over MCP (audit, scores, redirections, 404 logs, settings, and more). This app adds a tool that saves the SEO title, meta description, and focus keyword of a post. Rank Math recalculates a post's score only when you open and save the post in its editor.

## Security with All-In-One Security

The site page shows the security score, the protections that are off, the locked IP addresses, and the failed logins of the last 7 days. You can unlock an address there or through Prompt. Change the settings themselves in wp-admin.

Keep these three off, because they lock this app out of the site:

- Disable application password
- Disallow unauthorized REST requests (or whitelist the routes `wp`, `wp-manage`, `mcp` and `rankmath`)
- HTTP authentication for the frontend

All-In-One Security has no API, so the connector uses its internal classes. It was tested with version 5.5.1.

## How Prompt works

The server runs the `claude` installed on this computer, with the login and model from `~/.claude/settings.json`. It does not use your Claude Code hooks, plugins, permission rules, or built-in tools. Claude runs with permissions bypassed (like `--dangerously-skip-permissions`), so changes to the site happen at once, without a confirmation. It can only use the tools of the site, not the files or terminal of this computer.

You can choose a different model for this app on the dashboard. That choice is stored in the database and overrides `WP_MANAGE_MODEL` in `.env`.

## Security

- The app has no login and only accepts connections from this computer. Do not expose it to the internet.
- Application Passwords are stored unencrypted in `data/wp-manage.db`, which only your user account can read.
- Your prompts, and the site content and search data the AI reads, are sent to the service your Claude Code uses.
- A prompt can change, publish, or delete site content, and update WordPress and plugins, right away. Keep backups, and try it on a staging site first.
- The app does not make a backup before an update.

## Database

The schema is in `server/schema.ts`. After changing it, run `pnpm db:generate`. Migrations are applied when the server starts.
