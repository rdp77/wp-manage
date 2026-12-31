import { Details } from '@/components/details'
import { IndexHistory } from '@/components/index-history'
import { TextLink } from '@/components/links'
import { SiteCheckCard } from '@/components/site-check-card'
import { Stat } from '@/components/stat'
import { formatCount, formatTime } from '@/format'
import type { IndexedPage, IndexReport, SiteView } from '../../shared/types'

/** Google's reasons, in the words of this app, with what to do. */
const REASONS: Record<string, { label: string; advice: string }> = {
  'Crawled - currently not indexed': {
    label: 'Read by Google, but not included',
    advice:
      'Usually because Google finds the content not useful enough, or too similar to another page. Improve it, or merge similar pages.',
  },
  'Discovered - currently not indexed': {
    label: 'Found, but not read yet',
    advice:
      'Google postponed reading it. Remove unimportant pages, and link to it from pages that are indexed.',
  },
  'URL is unknown to Google': {
    label: 'Unknown to Google',
    advice:
      'Check that the sitemap is submitted in Search Console, and that another page links to this one.',
  },
  'Duplicate, Google chose different canonical than user': {
    label: 'Seen as the same as another page',
    advice: 'Merge it with the similar page, or make the content different.',
  },
  'Duplicate without user-selected canonical': {
    label: 'Seen as the same as another page',
    advice: 'Merge it with the similar page, or make the content different.',
  },
  "Excluded by 'noindex' tag": {
    label: 'Marked noindex',
    advice: 'Change this in the Rank Math settings if this page should appear.',
  },
  'Page with redirect': {
    label: 'Redirects to another address',
    advice: 'This is fine if the redirect is intended.',
  },
  'Not found (404)': {
    label: 'Page not found when Google read it',
    advice: 'Open the page. If it works, ask Google to read it again.',
  },
  'Soft 404': {
    label: 'Seen as an empty page',
    advice: 'Add clear content to this page.',
  },
  'Server error (5xx)': {
    label: 'The site failed when Google read it',
    advice: 'Check the error log at your hosting.',
  },
  'Blocked by robots.txt': {
    label: 'Blocked by robots.txt',
    advice: 'Remove the rule that blocks it from robots.txt.',
  },
}

export const IndexStatusCard = ({ site }: { site: SiteView }) => (
  <SiteCheckCard<IndexReport>
    site={site}
    name="index"
    title="Google index status"
    description="Which pages are in Google, and why the others are not."
    feature="the index status"
    unit="pages"
    button="Check index"
    empty="No results yet. Each page takes about a second."
  >
    {(report, running) => (
      <>
        {/* A finished check adds a point, so the chart loads again. */}
        <IndexHistory key={String(running)} site={site} />
        {report && <IndexSummary report={report} />}
      </>
    )}
  </SiteCheckCard>
)

function IndexSummary({ report: { pages } }: { report: IndexReport }) {
  const missing = pages.filter((page) => !page.indexed)
  const groups = Object.entries(Object.groupBy(missing, (page) => page.reason))
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="In Google" value={pages.length - missing.length} />
        <Stat label="Not in Google" value={missing.length} />
        <Stat label="Checked" value={pages.length} />
      </dl>
      {groups.map(([reason, group = []]) => (
        <ReasonGroup key={reason} reason={reason} pages={group} />
      ))}
    </>
  )
}

function ReasonGroup({
  reason,
  pages,
}: {
  reason: string
  pages: IndexedPage[]
}) {
  // Google writes some reasons with curly quotes.
  const known = REASONS[reason.replace(/[‘’]/g, "'")]
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-medium text-sm">{known?.label ?? reason}</h3>
      {known && <p className="text-muted-foreground text-sm">{known.advice}</p>}
      <Details title={`Show ${formatCount(pages.length, 'page')}`}>
        {pages.map(({ url, title, lastCrawl }) => (
          <li key={url} className="flex flex-col">
            <TextLink href={url}>{title || url}</TextLink>
            <span className="text-muted-foreground">
              {lastCrawl ? `Last read ${formatTime(lastCrawl)}` : 'Never read'}
            </span>
          </li>
        ))}
      </Details>
    </section>
  )
}
