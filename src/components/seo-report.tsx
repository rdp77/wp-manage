import { Link } from '@tanstack/react-router'
import { cn } from 'cn'
import { api, useAction } from '@/api'
import { Details } from '@/components/details'
import { ButtonLink, TextLink } from '@/components/links'
import { ErrorNote } from '@/components/page'
import { Stat } from '@/components/stat'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { CardContent, CardFooter } from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import { formatCount, formatTime } from '@/format'
import type { PluginReport, SeoReport, SiteView } from '../../shared/types'

export function SeoReportView({
  site,
  report: { posts, worst, audit },
  onChange,
}: {
  site: SiteView
  report: SeoReport
  onChange: (result: PluginReport<SeoReport>) => void
}) {
  const { busy, error, run } = useAction()
  const runAudit = () =>
    run('audit', async () => {
      const result = await api<PluginReport<SeoReport>>(
        'POST',
        `/sites/${site.id}/seo-audit`,
        {},
      )
      if ('report' in result && !result.report.audit)
        throw new Error(
          'Rank Math gave no audit result. Check that its SEO Analysis module is active and up to date.',
        )
      onChange(result)
    })

  return (
    <>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            label="Site audit score"
            value={audit ? `${audit.score}/100` : '-'}
          />
          <Stat label="Content with a good score" value={posts.good} />
          <Stat label="Content to improve" value={posts.fair + posts.bad} />
          <Stat label="Content without a score" value={posts.unscored} />
        </dl>
        <p className="text-muted-foreground text-sm">
          {audit
            ? `Last audit ${formatTime(audit.date)}.`
            : 'The site audit has never run.'}{' '}
          {audit &&
            !audit.complete &&
            'The Rank Math server could not be reached, so this score covers only some of the tests. '}
          Of {posts.total} published posts and pages, those above 80 have a good
          score. Rank Math scores content only after it is opened in its editor.
        </p>
        {audit && audit.problems.length > 0 && (
          <Details
            title={`Show ${formatCount(audit.problems.length, 'audit problem')}`}
          >
            {audit.problems.map((problem) => (
              <li key={problem.id} className="flex flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  {problem.title}
                  <Badge
                    variant={
                      problem.status === 'fail' ? 'destructive' : 'outline'
                    }
                  >
                    {problem.status === 'fail' ? 'Failed' : 'Warning'}
                  </Badge>
                </span>
                <span className="wrap-anywhere text-muted-foreground">
                  {problem.detail}
                </span>
              </li>
            ))}
          </Details>
        )}
        {worst.length > 0 && (
          <Details title="Show the content with the lowest scores">
            {worst.map((post) => (
              <li
                key={post.id}
                className="flex items-start justify-between gap-4"
              >
                <TextLink href={post.editUrl ?? post.url}>
                  {post.title}
                </TextLink>
                <span className="tabular-nums">{post.score}</span>
              </li>
            ))}
          </Details>
        )}
        <ErrorNote>{error}</ErrorNote>
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        <Button disabled={busy !== null} onClick={runAudit}>
          {busy && <Spinner data-icon="inline-start" />}
          {busy ? 'Auditing…' : 'Run audit'}
        </Button>
        {posts.fair + posts.bad > 0 && (
          <Link
            to="/sites/$siteId/seo-fix"
            params={{ siteId: String(site.id) }}
            className={cn(buttonVariants({ variant: 'outline' }))}
          >
            Fix with Claude
          </Link>
        )}
        <Link
          to="/sites/$siteId/cleanup"
          params={{ siteId: String(site.id) }}
          className={cn(buttonVariants({ variant: 'outline' }))}
        >
          Tidy up content
        </Link>
        <ButtonLink href={`${site.url}/wp-admin/admin.php?page=rank-math`}>
          Open Rank Math
        </ButtonLink>
      </CardFooter>
    </>
  )
}
