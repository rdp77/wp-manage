import { useState } from 'react'
import { api, useAction, useApi, usePolling } from '@/api'
import { Details } from '@/components/details'
import { ButtonLink, TextLink } from '@/components/links'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { PluginActivity } from '@/components/plugin-state'
import { ReportCard } from '@/components/report-card'
import { Button } from '@/components/ui/button'
import { CardContent } from '@/components/ui/card'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item'
import { Skeleton } from '@/components/ui/skeleton'
import { formatArticleSearch, formatTime } from '@/format'
import type {
  Article,
  PluginReport,
  SiteView,
  TurnauRefresh,
  TurnauRefreshText,
} from '../../shared/types'

/** Improves published articles that can do better in Google. */
export function TurnauRefreshCard({
  site,
  blocked,
}: {
  site: SiteView
  /** Turnau cannot use its AI now. */
  blocked: boolean
}) {
  const path = `/sites/${site.id}/turnau`
  const { result, reload, setData } = useApi<PluginReport<TurnauRefresh>>(
    `${path}/refresh`,
  )
  const running =
    result !== null &&
    'data' in result &&
    'report' in result.data &&
    result.data.report.task?.running === true
  usePolling(`${path}/refresh`, running, setData)

  return (
    <ReportCard
      title="Improve articles"
      description="Published articles that lose clicks in Google, or rank just below the top."
      result={result}
      onRetry={reload}
    >
      {(refresh) => (
        <RefreshLists
          site={site}
          path={path}
          refresh={refresh}
          blocked={blocked}
          onChange={async () => setData(await api('GET', `${path}/refresh`))}
        />
      )}
    </ReportCard>
  )
}

function RefreshLists({
  site,
  path,
  refresh,
  blocked,
  onChange,
}: {
  site: SiteView
  path: string
  refresh: TurnauRefresh
  blocked: boolean
  onChange: () => Promise<void>
}) {
  const { connected, readAt, task, waiting, candidates } = refresh
  const { busy, error, run } = useAction()
  const start = (action: string, body: object) =>
    run(action, async () => {
      await api('POST', `${path}/${action}`, body)
      await onChange()
    })
  const running = task?.running ?? false
  const disabled = running || busy !== null
  const activity = task?.id ? 'Writing a new text' : 'Reading Search Console'

  return (
    <CardContent className="flex flex-col gap-4">
      <PluginActivity title={running ? activity : null}>
        This can take a few minutes. You can leave this page.
      </PluginActivity>
      <ErrorNote>{error ?? task?.error}</ErrorNote>
      {waiting.length > 0 && (
        <section className="flex flex-col gap-3">
          <h3 className="font-medium text-sm">Ready for your review</h3>
          <ItemGroup>
            {waiting.map((article) => (
              <WaitingText
                key={article.id}
                path={path}
                article={article}
                onDecided={onChange}
              />
            ))}
          </ItemGroup>
        </section>
      )}
      {connected ? (
        <section className="flex flex-col gap-3">
          <h3 className="font-medium text-sm">Worth improving</h3>
          <Candidates
            candidates={candidates}
            wasRead={readAt !== null}
            disabled={disabled || blocked}
            onPrepare={(id) => start('refresh-prepare', { id })}
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              disabled={disabled}
              onClick={() => start('refresh-read', {})}
            >
              Read Search Console now
            </Button>
            <p className="text-muted-foreground text-sm">
              {readAt
                ? `Last read ${formatTime(readAt)}. Turnau reads it once a week.`
                : 'Not read yet.'}
            </p>
          </div>
        </section>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="text-muted-foreground text-sm">
            Connect Search Console in the settings of Turnau. It needs its own
            Google service account: the connection of Site Kit does not count
            here.
          </p>
          <ButtonLink
            href={`${site.url}/wp-admin/admin.php?page=turnau-settings#search`}
          >
            Open Turnau settings
          </ButtonLink>
        </div>
      )}
    </CardContent>
  )
}

function Candidates({
  candidates,
  wasRead,
  disabled,
  onPrepare,
}: {
  candidates: TurnauRefresh['candidates']
  wasRead: boolean
  disabled: boolean
  onPrepare: (id: number) => void
}) {
  if (!candidates.length)
    return (
      <p className="text-muted-foreground text-sm">
        {wasRead
          ? 'Nothing to improve now. New articles appear here after 90 days at the earliest.'
          : 'Articles appear here after Search Console was read.'}
      </p>
    )
  return (
    <ItemGroup>
      {candidates.map(({ article, reason, google, searches }) => (
        <Item key={article.id} variant="outline" role="listitem">
          <ItemContent className="min-w-48">
            <ArticleTitle article={article} />
            <ItemDescription>{reason}</ItemDescription>
            <p className="text-muted-foreground text-sm">
              {formatArticleSearch(google)}
            </p>
            {searches.length > 0 && (
              <p className="wrap-anywhere text-muted-foreground text-sm">
                Searches: {searches.join(', ')}
              </p>
            )}
          </ItemContent>
          <ItemActions>
            <ConfirmButton
              variant="outline"
              size="sm"
              disabled={disabled}
              title={`Prepare a new text for "${article.title}"?`}
              description="This uses AI tokens in Turnau. The live article does not change until you publish the new text."
              confirmLabel="Prepare"
              onConfirm={() => onPrepare(article.id)}
            >
              Prepare new text<span className="sr-only"> {article.title}</span>
            </ConfirmButton>
          </ItemActions>
        </Item>
      ))}
    </ItemGroup>
  )
}

const ArticleTitle = ({ article }: { article: Article }) => (
  <ItemTitle className="wrap-anywhere">
    <TextLink href={article.url}>{article.title || 'Untitled'}</TextLink>
  </ItemTitle>
)

function WaitingText({
  path,
  article,
  onDecided,
}: {
  path: string
  article: Article
  onDecided: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  return (
    <Item variant="outline" role="listitem">
      <ItemContent className="min-w-48">
        <ArticleTitle article={article} />
      </ItemContent>
      <ItemActions>
        <Button
          variant="outline"
          size="sm"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          Review<span className="sr-only"> {article.title}</span>
        </Button>
      </ItemActions>
      {open && (
        <div className="flex basis-full flex-col gap-3 text-sm">
          <Review path={path} article={article} onDecided={onDecided} />
        </div>
      )}
    </Item>
  )
}

function Review({
  path,
  article: { id, title },
  onDecided,
}: {
  path: string
  article: Article
  onDecided: () => Promise<void>
}) {
  const { result, reload } = useApi<TurnauRefreshText>(
    `${path}/refresh-text?id=${id}`,
  )
  const { busy, error, run } = useAction()
  if (!result)
    return (
      <div role="status" aria-label="Loading the new text">
        <Skeleton className="h-48" />
      </div>
    )
  if ('error' in result)
    return <ErrorNote onRetry={reload}>{result.error}</ErrorNote>
  const { time, note, lostLinks, lines } = result.data
  const decide = (action: string) =>
    run(action, async () => {
      await api('POST', `${path}/${action}`, { id, time })
      await onDecided()
    })

  return (
    <>
      <p className="text-muted-foreground">
        Lines with − go, lines with + are new. Long parts that stay are
        shortened. The title, address, photos and description stay the same.
      </p>
      {note && <p>The new text still has a problem: {note}</p>}
      {lostLinks.length > 0 && (
        <Details title={`Show links that are gone (${lostLinks.length})`}>
          {lostLinks.map((link) => (
            <li key={link} className="wrap-anywhere">
              {link}
            </li>
          ))}
        </Details>
      )}
      <Comparison title={title} lines={lines} />
      <ErrorNote>{error}</ErrorNote>
      <div className="flex flex-wrap gap-2">
        <ConfirmButton
          size="sm"
          disabled={busy !== null}
          title={`Publish the new text of "${title}"?`}
          description="Visitors see it at once. WordPress keeps the old text as a revision."
          confirmLabel="Publish"
          onConfirm={() => decide('refresh-publish')}
        >
          Publish new text
        </ConfirmButton>
        <ConfirmButton
          variant="outline"
          size="sm"
          disabled={busy !== null}
          title={`Discard the new text of "${title}"?`}
          description="The article does not change. Turnau does not suggest it again for 90 days."
          confirmLabel="Discard"
          destructive
          onConfirm={() => decide('refresh-discard')}
        >
          Discard
        </ConfirmButton>
      </div>
    </>
  )
}

function Comparison({
  title,
  lines,
}: {
  title: string
  lines: TurnauRefreshText['lines']
}) {
  return (
    <section
      // Without a tab stop, the keyboard cannot scroll it.
      // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls
      tabIndex={0}
      aria-label={`Changes in ${title}`}
      className="max-h-96 overflow-y-auto rounded-md border p-3 focus-visible:outline-2 focus-visible:outline-ring"
    >
      {lines.map(({ change, text }, index) => (
        <Line
          // biome-ignore lint/suspicious/noArrayIndexKey: the lines never change, and can be equal
          key={index}
          change={change}
          text={text}
        />
      ))}
    </section>
  )
}

function Line({ change, text }: TurnauRefreshText['lines'][number]) {
  // Shortened, so a long paragraph does not hide the changes.
  if (change === 'same')
    return <p className="wrap-anywhere my-0.5 ml-5 line-clamp-2">{text}</p>
  const isNew = change === 'added'
  const Tag = isNew ? 'ins' : 'del'
  return (
    <Tag
      className={`wrap-anywhere relative block py-0.5 pl-5 ${isNew ? 'bg-muted font-medium no-underline' : 'text-muted-foreground'}`}
    >
      <span aria-hidden="true" className="absolute left-1">
        {isNew ? '+' : '−'}
      </span>
      <span className="sr-only">{isNew ? 'New: ' : 'Gone: '}</span>
      {text}
    </Tag>
  )
}
