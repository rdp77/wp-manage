import { useState } from 'react'
import { api, useAction, useApi } from '@/api'
import { ErrorNote } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { formatCount } from '@/format'
import { withQuery } from '@/plugin-list'
import type {
  ShortsmithVideo,
  ShortsmithVideoDetails as VideoDetails,
} from '../../shared/types'

/** The transcript, and the articles of a test run. Loads when it is opened. */
export function ShortsmithVideoDetails({
  path,
  video,
  onSaved,
}: {
  path: string
  video: ShortsmithVideo
  onSaved: () => Promise<unknown>
}) {
  const [open, setOpen] = useState(false)
  const words = video.transcriptWords
    ? formatCount(video.transcriptWords, 'word')
    : 'none yet'
  return (
    <div className="flex basis-full flex-col items-start gap-3">
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {video.hasPreview && 'Test result and '}
        {video.hasPreview ? 'transcript' : 'Transcript'} ({words})
        <span className="sr-only"> of {video.title}</span>
      </Button>
      {open && (
        <Loaded
          // Loads again when the plugin has a new transcript or test result.
          key={`${video.transcriptWords} ${video.hasPreview}`}
          path={path}
          videoId={video.videoId}
          onSaved={onSaved}
        />
      )}
    </div>
  )
}

function Loaded({
  path,
  videoId,
  onSaved,
}: {
  path: string
  videoId: string
  onSaved: () => Promise<unknown>
}) {
  const { result, reload } = useApi<VideoDetails>(
    withQuery(`${path}/video`, { videoId }),
  )
  if (!result)
    return (
      <div role="status" aria-label="Loading transcript" className="w-full">
        <Skeleton className="h-24" />
      </div>
    )
  if ('error' in result)
    return <ErrorNote onRetry={reload}>{result.error}</ErrorNote>
  const { transcript, canEdit, preview } = result.data
  return (
    <div className="flex w-full flex-col gap-4 text-sm">
      {preview.map((article) => (
        <article
          key={article.language}
          lang={article.language}
          className="flex flex-col gap-2"
        >
          <h4 className="wrap-anywhere font-medium">
            {article.language.toUpperCase()}: {article.title}
          </h4>
          <p className="text-muted-foreground">{article.description}</p>
          <p className="wrap-anywhere max-h-64 overflow-y-auto">
            {article.text}
          </p>
        </article>
      ))}
      {canEdit ? (
        <TranscriptForm
          path={path}
          videoId={videoId}
          transcript={transcript}
          onSaved={async () => {
            await onSaved()
            reload()
          }}
        />
      ) : (
        <p className="wrap-anywhere max-h-64 overflow-y-auto whitespace-pre-wrap">
          {transcript}
        </p>
      )}
    </div>
  )
}

function TranscriptForm({
  path,
  videoId,
  transcript,
  onSaved,
}: {
  path: string
  videoId: string
  transcript: string
  onSaved: () => Promise<unknown>
}) {
  const [text, setText] = useState(transcript)
  const { busy, error, run } = useAction()
  const id = `transcript-${videoId}`
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        run('save', async () => {
          await api('POST', `${path}/transcript`, { videoId, transcript: text })
          await onSaved()
        })
      }}
    >
      <Field>
        <FieldLabel htmlFor={id}>Transcript</FieldLabel>
        <Textarea
          id={id}
          rows={6}
          className="max-h-64"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </Field>
      <ErrorNote>{error}</ErrorNote>
      <Button
        type="submit"
        size="sm"
        className="self-start"
        disabled={busy !== null || text === transcript}
      >
        {busy && <Spinner data-icon="inline-start" />}
        Save transcript
      </Button>
    </form>
  )
}
