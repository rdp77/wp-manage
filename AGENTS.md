# WP Manage: rules for agents

A local web app to manage WordPress sites. Read `README.md` for what it does and how it runs.

These rules apply to every change. When two rules conflict, choose the simpler code.

## Code

**Keep it simple**

- Write the least code that solves the actual request. Add no options, layers or abstractions for later.
- Use the platform and the installed libraries before writing your own helper or adding a dependency.
- Return early instead of nesting. Give a function one job. Biome rejects a cognitive complexity above 15 and nested ternaries; split the function instead of silencing the rule.

**Keep it readable**

- Choose names that say what a thing is or does. Avoid abbreviations.
- Comment only what the code cannot say: a reason, a limit, or odd behaviour of WordPress or a plugin.
- Write everything in plain English: code, comments, documentation, tests, and the text the user sees.

**Keep it maintainable**

- Put one topic in a file. Consider a split at about 300 lines.
- Search for an existing helper or component before writing one. Do not keep the same logic in two places.
- Types used by both server and browser belong in `shared/types.ts`.
- Remove code that is no longer used. `pnpm knip` finds it.

**Keep it robust**

- Run work that takes longer than a few seconds in the server, and let the page follow it. Closing the page must not leave it half done.
- Validate everything that enters the server with Zod. In the connector, use REST `args` and a `permission_callback` on every route.
- Handle the failures that really happen: site unreachable, plugin missing or outdated, login refused, timeout. Tell the user what happened and what to do next.
- Never hide an error or report success without checking. One failing site or plugin must not break the rest of the page.
- Internal classes of other plugins can change with any update. Catch `Throwable` around them in the connector.
- Never send a stored Application Password to the browser, to Claude, or to another domain.
- Add or adjust a test in `server/app.test.ts` when server behaviour changes.

## Interface

- Build with shadcn/ui from `src/components/ui`. Add a missing one with `pnpm dlx shadcn@latest add <name>`, and do not edit those files.
- Use the shared components, so the same thing looks the same everywhere:

| Need                                           | Use                                                      |
| ---------------------------------------------- | -------------------------------------------------------- |
| Page with title and actions                    | `Page` in `page.tsx`                                     |
| Section of a page                              | `Card` with header, content and footer                   |
| Key number                                     | `Stat` in `stat.tsx`                                     |
| Error, also with a "Try again" button          | `ErrorNote` in `page.tsx`                                |
| Something missing on the site                  | `SetupNotice` or `ConnectorNotice` in `setup-notice.tsx` |
| Why a plugin cannot work, or its progress      | `PluginProblem`, `PluginActivity` in `plugin-state.tsx`  |
| Keyword or video with its articles             | `ArticleItem` in `article-item.tsx`                      |
| Following background work                      | `usePolling` in `src/api.ts`                             |
| Long list that starts closed                   | `Details` in `details.tsx`                               |
| Link to another website                        | `TextLink` or `ButtonLink` in `links.tsx`                |
| Risky action                                   | `ConfirmButton` in `page.tsx`                            |
| Numbers, dates and plurals                     | `src/format.ts`                                          |
| Loading data after the page opens              | `useApi` in `src/api.ts`                                 |
| Updating everything on one or more sites       | `useUpdateJobs` in `src/updates.ts`                      |
| Following a backup or restore                  | `useBackupJob` in `src/backup-job.ts`                    |
| Following other work in the server             | `useJob` in `src/job.ts`                                 |
| Following a prompt run                         | `useChatRun` in `src/chat-run.ts`                        |
| Plugin or theme with its updates               | `UpdatableItem` in `updatable-item.tsx`                  |
| What the background checks found wrong         | `SiteWarnings` in `site-warnings.tsx`                    |
| Check of a whole site that takes minutes       | `SiteCheckCard` in `site-check-card.tsx`                 |
| List of a plugin with filters and pages        | `usePluginList`, `useSelection` in `src/plugin-list.ts`  |
| Search, filter, pages and choosing rows        | `list-controls.tsx`                                      |
| Less common actions of one item                | `ActionMenu` in `action-menu.tsx`                        |
| Text field or checkbox in a form with a hint   | `TextField`, `CheckField` in `form-fields.tsx`           |
| Report of a plugin                             | `ReportCard` in `report-card.tsx`                        |
| 7-Zip or zpaq is not installed                 | `MissingPrograms` in `missing-programs.tsx`              |
| Version and update of a plugin on its own page | `PluginVersion` in `plugin-version.tsx`                  |
| Plugin that is inactive or not installed       | `MissingPlugin` in `missing-plugin.tsx`                  |
| Report of a plugin its page cannot do without  | `RequiredPluginCard` in `required-plugin-card.tsx`       |
| Showing the stored result while loading        | second argument of `useApi`                              |
| Results of every site for the main dashboard   | `useSiteSummaries` in `src/overview.ts`                  |
| Something missing for Google data              | `GoogleNotice` in `google-notice.tsx`                    |
| Running an action                              | `useAction` in `src/api.ts`                              |

- Use theme colours such as `text-muted-foreground`, never fixed ones. Space with `gap-*`.
- Every view needs a loading, an empty and an error state.
- It must work at 360 px wide, in dark mode, and with the keyboard.
- Keep the menu at the top. Do not add a sidebar.

## Where things are

- `server/app.ts`: API routes. `wordpress.ts`: calls to a site and their errors. `connector.ts`: what the app asks of a site.
- `server/content-plugins.ts`: Turnau and Shortsmith. `database-cleaner.ts`: Advanced Database Cleaner, always after a backup when data is lost. `plugin-routes.ts`: the API routes of all three.
- `server/site-routes.ts`: API routes of one site. A route that changes a site needs a line in `ACTIONS` in `activity.ts`.
- `server/reports.ts`: latest stored results. `monitor.ts`: checks while the app runs. `secrets.ts`: encryption.
- `server/checked-change.ts`: a change with a check afterwards, and how it is undone. `updates.ts`: the changes that use it. `update-job.ts`: updates of one or more sites in the background, several jobs at once for different sites. `health.ts`: whether pages open. `rollback.ts`: asks the connector to undo a change of a plugin or theme.
- `includes/recovery.php` in the connector runs before all plugins, without login or admin functions. Test every change to it with a plugin that stops WordPress from loading.
- `server/site-backup`: backups of sites. `create.ts` makes one, `restore.ts` puts one back, `archive.ts` is the file format, `store.ts` the places and the limit, `job.ts` the one that runs, `programs.ts` whether 7-Zip and zpaq are installed, `encryption.ts` the password, `before-update.ts` the backup before an update. `server/backup.ts` is only the database of this app.
- `server/site-lock.ts`: only one update, backup or restore of a site at a time. During a restore, `app.ts` refuses every change of that site.
- `restore/agent.php` in the connector restores without WordPress. Every action must survive being repeated or cut off, and after `commit` has begun nothing may be undone. `server/restore-agent.test.ts` tests it with a real database. Test changes by stopping the app during the swap, and compare files and tables with the state before.
- `server/site-backup/session.ts`: the restore script on a site, from start to clean-up, also after the app was closed. `core-rollback.ts` uses it to put WordPress itself back.
- `server/site-check.ts`: a weekly check with a stored report. `index-status.ts`, `link-check.ts` and `speed-check.ts` use it. `vulnerabilities.ts`: known security problems. `heartbeat.ts`: when the app was off.
- `server/uptime-kuma.ts`: reads the monitors of an Uptime Kuma server, and reports to it that this app runs.
- `server/github-plugins.ts`: plugins that come from GitHub releases, and the token for private ones. `auto-update.ts` installs their new releases. `includes/packages.php` in the connector receives them.
- `server/merge.ts`: proposals to merge similar posts.
- `server/backup.ts`: backup and restore of the database. List a new table in `TABLES`.
- `server/elementor.ts`: calls to Elementor MCP, and the Atomic Editor.
- `server/preview.ts`: preview of an Elementor page. `src/elementor-page.ts`: which page a chat changed.
- `server/chat.ts`: a prompt run. `chat-routes.ts`: its API routes. `app-tools.ts`: tools this app gives Claude.
- `src/components/supported-plugins-card.tsx`: what the dashboard says about each plugin. Change it when support for a plugin changes.
- `src/theme.ts`: light and dark mode.
- `src/routes`: pages. `index.tsx` is the dashboard of all sites, `sites.$siteId.index.tsx` the dashboard of one site. `src/components`: shared parts.
- `wordpress/wp-manage-connector`: the WordPress plugin, one file per feature in `includes`. Raise its version when its behaviour changes.

## Before you finish

```sh
pnpm lint && pnpm build && pnpm knip && pnpm test
```

- Look at interface changes in a real browser. Try connector changes on a throwaway WordPress, never on a site of the user.
- Update `README.md` when usage changes.
- Say what you did not test. Commit only when the user asks.
