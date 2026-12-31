import { type Change, runChecked } from './checked-change.ts'
import * as connector from './connector.ts'
import { prepareCoreRollback } from './core-rollback.ts'
import { findWorkingPages } from './health.ts'
import {
  type Extension,
  prepareActivation,
  prepareRollback,
  restorePreviousVersion,
} from './rollback.ts'
import type { Site } from './schema.ts'
import { backUpBeforeUpdate } from './site-backup/before-update.ts'
import { withSiteLock } from './site-lock.ts'

/** The folder of a plugin or theme, for when its name is not at hand. */
const slug = (extension: Extension) =>
  'theme' in extension ? extension.theme : extension.plugin.split('/')[0]

export const extensionUpdate = (
  site: Site,
  extension: Extension,
  name = slug(extension),
): Change => ({
  name,
  prepare: () => prepareRollback(site, extension),
  run: () =>
    'theme' in extension
      ? connector.updateTheme(site, extension.theme)
      : connector.updatePlugin(site, extension.plugin),
})

export const coreUpdate = (site: Site): Change => ({
  name: 'WordPress',
  prepare: () => prepareCoreRollback(site),
  run: () => connector.updateCore(site),
})

/** One update for Claude, which waits for the result. */
export const updateNow = (site: Site, change: Change) =>
  withSiteLock(site.id, 'An update of this site', async () => {
    await backUpBeforeUpdate(site)
    return runChecked(change, await findWorkingPages(site))
  })

export const restoreExtension = (site: Site, extension: Extension) =>
  withSiteLock(site.id, 'Putting back an old version', async () =>
    runChecked(
      {
        name: `Old version of ${slug(extension)}`,
        run: () => restorePreviousVersion(site, extension),
      },
      await findWorkingPages(site),
    ),
  )

export const setPluginActive = (site: Site, plugin: string, active: boolean) =>
  withSiteLock(site.id, 'A change of a plugin', async () =>
    runChecked(
      {
        name: `${active ? 'Activating' : 'Deactivating'} ${slug({ plugin })}`,
        prepare: async () =>
          active
            ? prepareActivation(site, plugin)
            : {
                run: () => connector.setPluginActive(site, plugin, true),
                result: 'The plugin is active again',
              },
        run: () => connector.setPluginActive(site, plugin, active),
      },
      await findWorkingPages(site),
    ),
  )
