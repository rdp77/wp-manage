import { Details } from '@/components/details'
import { TextLink } from '@/components/links'
import { SiteCheckCard } from '@/components/site-check-card'
import { Stat } from '@/components/stat'
import { formatCount } from '@/format'
import type { BrokenLink, LinkReport, SiteView } from '../../shared/types'

export const LinkCheckCard = ({ site }: { site: SiteView }) => (
  <SiteCheckCard<LinkReport>
    site={site}
    name="links"
    title="Broken links"
    description="Links and images in published posts and pages that lead nowhere."
    feature="the link check"
    unit="addresses"
    button="Check links"
    empty="No results yet. A large site takes several minutes."
  >
    {(report) => report && <LinkSummary report={report} />}
  </SiteCheckCard>
)

function LinkSummary({
  report: { pages, links, broken, isPartial },
}: {
  report: LinkReport
}) {
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Broken" value={broken.length} />
        <Stat label="Links and images" value={links} />
        <Stat label="Pages read" value={pages} />
      </dl>
      {isPartial && (
        <p className="text-muted-foreground text-sm">
          This site has more pages than one check reads, so the others are not
          in this result.
        </p>
      )}
      {broken.length > 0 && (
        <Details title={`Show ${formatCount(broken.length, 'broken link')}`}>
          {broken.map((link) => (
            <BrokenLinkItem key={link.url} link={link} />
          ))}
        </Details>
      )}
    </>
  )
}

const SHOWN_PAGES = 3

function BrokenLinkItem({
  link: { url, problem, pages },
}: {
  link: BrokenLink
}) {
  const more = pages.length - SHOWN_PAGES
  return (
    <li className="flex flex-col gap-1">
      <TextLink href={url}>{url}</TextLink>
      <span className="text-destructive">{problem}</span>
      <span className="wrap-anywhere text-muted-foreground">
        {pages.length === 0
          ? 'This is a published page of this site.'
          : 'Found on: '}
        {pages.slice(0, SHOWN_PAGES).map((page, index) => (
          <span key={page}>
            {index > 0 && ', '}
            <TextLink href={page}>{page}</TextLink>
          </span>
        ))}
        {more > 0 && ` and ${formatCount(more, 'other page')}`}
      </span>
    </li>
  )
}
