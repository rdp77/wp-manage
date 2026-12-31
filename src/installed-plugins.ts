import { getRouteApi, useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import type { SiteStatus } from '../shared/types'

type Status = SiteStatus | null | undefined

/** Plugins with a page of their own, by main file. Only sites that have them show it. */
const CONTENT_PLUGINS = [
  'turnau.php',
  'shortsmith.php',
  'advanced-db-cleaner.php',
]

/** Looks at the main file only: the folder can be another one, such as "turnau-main". */
export const findPlugin = (status: Status, mainFile: string) =>
  status?.plugins.find(({ file }) => file.endsWith(`/${mainFile}`))

/** The content plugins on the site, active or not. */
export const installedContentPlugins = (status: Status) =>
  CONTENT_PLUGINS.filter((mainFile) => findPlugin(status, mainFile))

const siteRoute = getRouteApi('/sites/$siteId')

/** Corrects the menu when a newer status has other plugins than the stored one. */
export function useMenuUpdate(status: Status) {
  const router = useRouter()
  const shown = siteRoute.useLoaderData().contentPlugins.join()
  const installed = status ? installedContentPlugins(status).join() : shown
  useEffect(() => {
    if (installed !== shown)
      router.invalidate({
        filter: ({ routeId }) => routeId === '/sites/$siteId',
      })
  }, [installed, shown, router])
}
