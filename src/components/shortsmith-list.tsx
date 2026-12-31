import { useState } from 'react'
import { api, useAction } from '@/api'
import { ActionMenu, type MenuAction } from '@/components/action-menu'
import { ArticleItem } from '@/components/article-item'
import { Pager, SearchField, SelectField } from '@/components/list-controls'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { ShortsmithVideoDetails } from '@/components/shortsmith-video-details'
import { ItemGroup } from '@/components/ui/item'
import { formatCount } from '@/format'
import type { usePluginList } from '@/plugin-list'
import type {
  ShortsmithReport,
  ShortsmithStatus,
  ShortsmithVideo,
} from '../../shared/types'

export const COST =
  'This uses AI tokens in Shortsmith. The articles may go live at once, depending on the Shortsmith settings.'

const STATUS: Record<ShortsmithStatus, string> = {
  pending: 'Waiting',
  processing: 'Processing',
  needs_transcript: 'Needs a transcript',
  published: 'Published',
  scheduled: 'Scheduled',
  drafted: 'Draft',
  dryrun: 'Test run',
  failed: 'Failed',
  duplicate: 'Duplicate',
  skipped: 'Not a Short',
}

export type ShortsmithJobInput = {
  kind: 'run' | 'fetch' | 'complete' | 'refresh'
  videoId?: string
  withoutAi?: boolean
  test?: boolean
}

/** The videos with their articles, and what can be done with them. */
export function VideoList({
  path,
  report,
  list,
  disabled,
  onStart,
}: {
  path: string
  report: ShortsmithReport
  list: ReturnType<typeof usePluginList>
  /** Shortsmith cannot take jobs now. */
  disabled: boolean
  onStart: (job: ShortsmithJobInput) => void
}) {
  const { videos, jobs } = report
  const { busy, error, run } = useAction()
  // Closes the details of a video that changed: a new transcript can have as many words.
  const [changes, setChanges] = useState<Record<string, number>>({})
  const canManage = jobs !== undefined
  const change = (videoId: string, action: string) =>
    run(action, async () => {
      await api('POST', `${path}/video`, { videoId, action })
      setChanges((all) => ({ ...all, [videoId]: (all[videoId] ?? 0) + 1 }))
      await list.reload()
    })
  const filtered = list.query.status || list.query.search

  return (
    <>
      {canManage && (
        <div className="flex flex-wrap items-end gap-3">
          <SelectField
            label="Status"
            value={list.query.status}
            options={{ '': 'All Shorts', ...STATUS }}
            onChange={(status) => list.show({ status })}
          />
          <SearchField
            value={list.query.search}
            onSearch={(search) => list.show({ search })}
          />
        </div>
      )}
      <ErrorNote>{error ?? list.error}</ErrorNote>
      {videos.length === 0 && (
        <p className="text-muted-foreground text-sm">
          {filtered
            ? 'No video matches.'
            : 'No videos yet. Click "Find new videos" to get them from YouTube.'}
        </p>
      )}
      <ItemGroup aria-busy={list.loading}>
        {videos.map((video) => (
          <ArticleItem
            key={video.videoId}
            title={video.title}
            status={STATUS[video.status]}
            failed={video.status === 'failed'}
            message={video.message}
            articles={video.articles}
            action={
              <>
                {video.canWrite && (
                  <ConfirmButton
                    variant="outline"
                    size="sm"
                    disabled={disabled}
                    title={`Write an article from "${video.title}"?`}
                    description={COST}
                    confirmLabel="Write"
                    onConfirm={() =>
                      onStart({ kind: 'run', videoId: video.videoId })
                    }
                  >
                    Write<span className="sr-only"> {video.title}</span>
                  </ConfirmButton>
                )}
                {canManage && (
                  <ActionMenu
                    name={video.title}
                    disabled={busy !== null}
                    actions={[
                      ...(disabled ? [] : jobActions(video, onStart)),
                      ...videoActions(video, (action) =>
                        change(video.videoId, action),
                      ),
                    ]}
                  />
                )}
              </>
            }
          >
            {canManage && (video.transcriptWords || video.canWrite) ? (
              <ShortsmithVideoDetails
                key={changes[video.videoId]}
                path={path}
                video={video}
                onSaved={list.reload}
              />
            ) : null}
          </ArticleItem>
        ))}
      </ItemGroup>
      <Pager
        page={report.page ?? 1}
        pages={report.pages ?? 1}
        total={report.total ?? 0}
        noun="video"
        disabled={list.loading}
        onPage={(page) => list.show({ page })}
      />
    </>
  )
}

/** Work that Shortsmith does in the background. */
function jobActions(
  {
    videoId,
    canWrite,
    transcriptWords,
    missingLanguages = [],
    isOutdated,
  }: ShortsmithVideo,
  onStart: (job: ShortsmithJobInput) => void,
): MenuAction[] {
  const actions: (MenuAction | false)[] = [
    canWrite && {
      label: 'Test without an article',
      confirm:
        'This uses AI tokens in Shortsmith. The result is only a preview.',
      run: () => onStart({ kind: 'run', videoId, test: true }),
    },
    canWrite &&
      Boolean(transcriptWords) && {
        label: 'Write without AI',
        confirm:
          'The article is made from the transcript. It may go live at once, depending on the Shortsmith settings.',
        run: () => onStart({ kind: 'run', videoId, withoutAi: true }),
      },
    missingLanguages.length > 0 && {
      label: `Write ${missingLanguages.join(', ').toUpperCase()}`,
      confirm: COST,
      run: () => onStart({ kind: 'complete', videoId }),
    },
    isOutdated === true && {
      label: 'Write again with the newest prompt',
      confirm:
        'This uses AI tokens in Shortsmith. The text of the live article is replaced. Its address and status stay.',
      run: () => onStart({ kind: 'refresh', videoId }),
    },
  ]
  return actions.filter((action) => action !== false)
}

/** What happens at once. */
function videoActions(
  {
    status,
    articles,
    transcriptWords,
    hasDrafts,
    canFixLanguage,
  }: ShortsmithVideo,
  onChange: (action: string) => void,
): MenuAction[] {
  const isLive = status === 'published' || status === 'scheduled'
  const isSkipped = status === 'skipped'
  const count = formatCount(articles.length, 'article')
  const actions: (MenuAction | false | undefined)[] = [
    hasDrafts && {
      label: 'Publish',
      confirm: 'The draft articles go live now.',
      run: () => onChange('publish'),
    },
    hasDrafts && {
      label: 'Schedule',
      confirm:
        'The draft articles go live at the next free time of the Shortsmith schedule.',
      run: () => onChange('schedule'),
    },
    isLive && {
      label: 'Move to draft',
      confirm: `Visitors can no longer see the ${count} of this video.`,
      destructive: true,
      run: () => onChange('draft'),
    },
    canFixLanguage && {
      label: 'Fix language in Polylang',
      run: () => onChange('fix-language'),
    },
    {
      label: transcriptWords ? 'Get transcript again' : 'Get transcript',
      confirm: `This uses a Supadata credit.${transcriptWords ? ' The present transcript is replaced.' : ''}`,
      run: () => onChange('fetch-transcript'),
    },
    isSkipped
      ? { label: 'This is a Short', run: () => onChange('mark-short') }
      : {
          label: 'This is not a Short',
          confirm: articles.length
            ? `The ${count} of this video become drafts, so visitors can no longer see them.`
            : 'No article is written from this video.',
          destructive: true,
          run: () => onChange('mark-no-short'),
        },
  ]
  return actions.filter((action) => typeof action === 'object')
}
