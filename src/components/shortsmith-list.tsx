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
  mode?: 'saved' | 'anyway'
}

/** The videos with their articles, and what can be done with them. */
export function VideoList({
  path,
  report,
  list,
  busy: starting,
  onStart,
}: {
  path: string
  report: ShortsmithReport
  list: ReturnType<typeof usePluginList>
  /** Another action has not ended yet. */
  busy: boolean
  onStart: (job: ShortsmithJobInput) => void
}) {
  const { videos, jobs } = report
  const { busy, error, run } = useAction()
  // Closes the details of a video that changed: a new transcript can have as many words.
  const [changes, setChanges] = useState<Record<string, number>>({})
  const canManage = jobs !== undefined
  const blocked = report.problem !== ''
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
            message={describe(video)}
            articles={video.articles}
            action={
              <>
                {video.canWrite && (
                  <WriteButton
                    video={video}
                    // A test result needs no AI, so a used-up budget is no problem.
                    disabled={starting || (blocked && !video.canUsePreview)}
                    onStart={onStart}
                  />
                )}
                {canManage && (
                  <ActionMenu
                    name={video.title}
                    disabled={busy !== null}
                    actions={[
                      ...(starting || blocked
                        ? []
                        : jobActions(video, onStart)),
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

const YOUTUBE: Record<string, string> = {
  changed: 'The title on YouTube changed.',
  missing: 'The video is gone from YouTube.',
}

const describe = ({ youtube = '', message }: ShortsmithVideo) =>
  [YOUTUBE[youtube], message].filter(Boolean).join(' · ')

/** The way to an article that fits the video best. */
function WriteButton({
  video,
  disabled,
  onStart,
}: {
  video: ShortsmithVideo
  disabled: boolean
  onStart: (job: ShortsmithJobInput) => void
}) {
  const { label, description, mode } = howToWrite(video)
  return (
    <ConfirmButton
      variant="outline"
      size="sm"
      disabled={disabled}
      title={`Write an article from "${video.title}"?`}
      description={description}
      confirmLabel={label}
      onConfirm={() => onStart({ kind: 'run', videoId: video.videoId, mode })}
    >
      {label}
      <span className="sr-only"> {video.title}</span>
    </ConfirmButton>
  )
}

function howToWrite({ canUsePreview, canWriteAnyway }: ShortsmithVideo): {
  label: string
  description: string
  mode?: ShortsmithJobInput['mode']
} {
  if (canUsePreview)
    return {
      label: 'Use test result',
      description:
        'The text of the test run becomes the article, without new AI tokens. It may go live at once, depending on the Shortsmith settings.',
      mode: 'saved',
    }
  if (canWriteAnyway)
    return {
      label: 'Write anyway',
      description: `A similar article exists already, so the two may compete in Google. ${COST}`,
      mode: 'anyway',
    }
  return { label: 'Write', description: COST }
}

/** Work that Shortsmith does in the background. */
function jobActions(
  {
    videoId,
    canWrite,
    transcriptWords,
    missingLanguages = [],
    isOutdated,
    canUsePreview,
    editedLanguages = [],
  }: ShortsmithVideo,
  onStart: (job: ShortsmithJobInput) => void,
): MenuAction[] {
  const edited = editedLanguages.join(', ').toUpperCase()
  const actions: (MenuAction | false)[] = [
    canUsePreview === true && {
      label: 'Write again with AI',
      confirm: `The test result is not used. ${COST}`,
      run: () => onStart({ kind: 'run', videoId }),
    },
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
      confirm: `${edited && `You may have edited these articles by hand: ${edited}. Your changes get lost. `}This uses AI tokens in Shortsmith. The text of the live article is replaced. Its address and status stay.`,
      destructive: edited !== '',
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
    youtube,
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
    youtube === 'changed' && {
      label: 'Dismiss title change',
      run: () => onChange('dismiss-change'),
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
