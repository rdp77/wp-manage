import { useState } from 'react'
import { api, useAction } from '@/api'
import { ErrorNote } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { formatCount } from '@/format'
import type { PluginReport, TurnauReport } from '../../shared/types'

export type TurnauChange = (result: PluginReport<TurnauReport>) => void

export function AddKeywords({
  path,
  onChange,
}: {
  path: string
  onChange: TurnauChange
}) {
  const [keywords, setKeywords] = useState('')
  return (
    <div className="flex flex-col gap-3">
      <Field>
        <FieldLabel htmlFor="turnau-keywords">Add keywords</FieldLabel>
        <Textarea
          id="turnau-keywords"
          value={keywords}
          onChange={(event) => setKeywords(event.target.value)}
          placeholder="online store website | cover the cost and how long it takes"
        />
        <FieldDescription>
          One per line. Add what the article should cover after a |.
        </FieldDescription>
      </Field>
      <AddButtons
        path={path}
        keywords={keywords}
        onAdded={(result) => {
          setKeywords('')
          onChange(result)
        }}
      />
    </div>
  )
}

/** Adds the keywords to the queue or as ideas, and says how many were new. */
export function AddButtons({
  path,
  keywords,
  onAdded,
}: {
  path: string
  /** One per line. */
  keywords: string
  onAdded: TurnauChange
}) {
  const [saved, setSaved] = useState('')
  const { busy, error, run } = useAction()
  const disabled = busy !== null || !keywords.trim()

  const add = (queue: boolean) => {
    setSaved('')
    run(queue ? 'queue' : 'idea', async () => {
      const { added, skipped } = await api<{ added: number; skipped: number }>(
        'POST',
        `${path}/keywords`,
        { keywords, queue },
      )
      setSaved(
        `${formatCount(added, 'keyword')} added.${skipped ? ` ${skipped} skipped, because they are too long or too similar to existing ones.` : ''}`,
      )
      onAdded(await api('GET', path))
    })
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={disabled} onClick={() => add(true)}>
          {busy === 'queue' && <Spinner data-icon="inline-start" />}
          Add to queue
        </Button>
        <Button
          variant="outline"
          disabled={disabled}
          onClick={() => add(false)}
        >
          {busy === 'idea' && <Spinner data-icon="inline-start" />}
          Save as ideas
        </Button>
      </div>
      <p role="status" className="text-sm empty:hidden">
        {saved}
      </p>
      <ErrorNote>{error}</ErrorNote>
    </>
  )
}
