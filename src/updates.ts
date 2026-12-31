import type { SiteStatus, UpdateItem, UpdateJob } from '../shared/types'
import { api, useApi, usePolling } from './api'
import { formatCount } from './format'
import { updatablePlugins, updatableThemes } from './site-status'

export const BACKUP =
  'When an update breaks the site, this app puts the old files of that plugin, theme or WordPress back, but not the database. For that you need a backup: make one on the Backup page first, or turn on "Back up before every update" there.'

/** What an update of everything on a site would change, in words. */
export const describeUpdates = (status: SiteStatus) =>
  [
    updatablePlugins(status).length > 0 &&
      `${formatCount(updatablePlugins(status).length, 'plugin')}`,
    updatableThemes(status).length > 0 &&
      `${formatCount(updatableThemes(status).length, 'theme')}`,
    status.core.newVersion && `WordPress ${status.core.newVersion}`,
  ]
    .filter(Boolean)
    .join(', ')

/** What a running update does now, as seen from one site. */
export const describeJob = (item?: UpdateItem) =>
  item?.state === 'running'
    ? (item.step ?? 'Preparing the update')
    : 'Waiting for the other sites of this update'

const PATH = '/updates'

const isRunning = (job: UpdateJob) => job.finishedAt === null

export const findUpdate = (jobs: UpdateJob[], siteId: number) =>
  jobs.flatMap(({ items }) => items).find((item) => item.siteId === siteId)

export const isUpdating = (jobs: UpdateJob[], siteId: number) =>
  findUpdate(jobs.filter(isRunning), siteId) !== undefined

/**
 * The updates that run in the server, also when this page was closed meanwhile.
 * With `siteId` only the one of that site.
 */
export function useUpdateJobs(onFinished: () => unknown, siteId?: number) {
  const { result, setData } = useApi<UpdateJob[]>(PATH)
  const ofPage = (all: UpdateJob[]) =>
    siteId === undefined ? all : all.filter((job) => findUpdate([job], siteId))
  const jobs = result && 'data' in result ? ofPage(result.data) : []
  const running = jobs.some(isRunning)

  usePolling<UpdateJob[]>(PATH, running, (next) => {
    const known = jobs.map(({ finishedAt }) => finishedAt)
    setData(next)
    if (
      ofPage(next).some(
        (job) => !isRunning(job) && !known.includes(job.finishedAt),
      )
    )
      onFinished()
  })

  return {
    jobs,
    running,
    /** `only` is one update, such as "core" or "theme:a". */
    start: async (siteIds: number[], only?: string) =>
      setData(await api<UpdateJob[]>('POST', PATH, { siteIds, only })),
  }
}
