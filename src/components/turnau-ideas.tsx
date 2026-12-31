import { type FormEvent, useId, useState } from 'react'
import { api, useAction } from '@/api'
import { TextField } from '@/components/form-fields'
import { ErrorNote } from '@/components/page'
import { PluginActivity } from '@/components/plugin-state'
import { AddButtons } from '@/components/turnau-keywords'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import { formatCount } from '@/format'
import type { TurnauIdea, TurnauIdeas } from '../../shared/types'

/** Lets the AI of Turnau suggest keywords, and adds the chosen ones. */
export function SuggestKeywords({
  path,
  last,
  blocked,
  onChange,
}: {
  path: string
  /** The last search, or null when there was none. */
  last: TurnauIdeas | null
  /** Turnau cannot use its AI now. */
  blocked: boolean
  onChange: () => Promise<unknown>
}) {
  const [topic, setTopic] = useState('')
  const [count, setCount] = useState('15')
  const { busy, error, run } = useAction()
  const running = last?.running ?? false

  const suggest = (event: FormEvent) => {
    event.preventDefault()
    run('suggest', async () => {
      await api('POST', `${path}/ideas`, { topic, count: Number(count) })
      await onChange()
    })
  }

  return (
    <section className="flex flex-col gap-3">
      <h3 className="font-medium text-sm">Need ideas?</h3>
      <form
        onSubmit={suggest}
        className="grid gap-3 sm:grid-cols-[1fr_6rem_auto] sm:items-end"
      >
        <TextField
          label="Topic (empty: based on your website)"
          value={topic}
          maxLength={200}
          onChange={(event) => setTopic(event.target.value)}
        />
        <TextField
          label="Ideas"
          type="number"
          min={5}
          max={50}
          required
          value={count}
          onChange={(event) => setCount(event.target.value)}
        />
        <Button
          type="submit"
          variant="outline"
          disabled={blocked || running || busy !== null}
        >
          {busy && <Spinner data-icon="inline-start" />}
          Suggest
        </Button>
      </form>
      <p className="text-muted-foreground text-sm">
        This uses AI tokens in Turnau. The score is the opinion of the AI about
        how well an idea fits. It says nothing about search volume.
      </p>
      <PluginActivity title={running ? 'Looking for keywords' : null}>
        This can take a few minutes. You can leave this page.
      </PluginActivity>
      <ErrorNote>{error ?? last?.error}</ErrorNote>
      {last && last.ideas.length > 0 && (
        <IdeaList
          key={last.time}
          path={path}
          topic={last.topic}
          ideas={last.ideas}
          onChange={onChange}
        />
      )}
    </section>
  )
}

function IdeaList({
  path,
  topic,
  ideas,
  onChange,
}: {
  path: string
  topic: string
  ideas: TurnauIdea[]
  onChange: () => Promise<unknown>
}) {
  const [chosen, setChosen] = useState(
    () => new Set(ideas.filter(({ good }) => good).map((idea) => idea.keyword)),
  )
  const open = ideas.filter(({ exists }) => !exists)
  const hidden = ideas.length - open.length
  const picked = open.filter(({ keyword }) => chosen.has(keyword))
  const choose = (keyword: string, checked: boolean) => {
    const next = new Set(chosen)
    if (checked) next.add(keyword)
    else next.delete(keyword)
    setChosen(next)
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        {formatCount(open.length, 'idea')}
        {topic ? ` about "${topic}"` : ' based on your website'},{' '}
        {picked.length} selected.
        {hidden > 0 &&
          ` ${hidden} not shown, because this site has them already.`}
      </p>
      <ul className="flex flex-col gap-3 empty:hidden">
        {open.map((idea) => (
          <li key={idea.keyword}>
            <Idea
              idea={idea}
              checked={chosen.has(idea.keyword)}
              onChange={(checked) => choose(idea.keyword, checked)}
            />
          </li>
        ))}
      </ul>
      <AddButtons
        path={path}
        keywords={picked
          .map(({ keyword, angle }) =>
            angle ? `${keyword} | ${angle}` : keyword,
          )
          .join('\n')}
        onAdded={onChange}
      />
    </div>
  )
}

function Idea({
  idea,
  checked,
  onChange,
}: {
  idea: TurnauIdea
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const id = useId()
  return (
    <Field orientation="horizontal">
      <Checkbox id={id} checked={checked} onCheckedChange={onChange} />
      <FieldContent>
        <FieldLabel htmlFor={id} className="wrap-anywhere">
          {idea.keyword}
        </FieldLabel>
        <FieldDescription>
          {`Score ${idea.score}. ${idea.reason} ${idea.angle}`}
        </FieldDescription>
      </FieldContent>
    </Field>
  )
}
