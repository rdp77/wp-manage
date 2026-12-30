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
import { formatTime } from '@/format'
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
          'Rank Math tidak memberi hasil audit. Pastikan modul SEO Analysis aktif dan versinya terbaru.',
        )
      onChange(result)
    })

  return (
    <>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            label="Skor audit situs"
            value={audit ? `${audit.score}/100` : '-'}
          />
          <Stat label="Konten skor baik" value={posts.good} />
          <Stat
            label="Konten perlu diperbaiki"
            value={posts.fair + posts.bad}
          />
          <Stat label="Konten belum dinilai" value={posts.unscored} />
        </dl>
        <p className="text-muted-foreground text-sm">
          {audit
            ? `Audit terakhir ${formatTime(audit.date)}.`
            : 'Audit situs belum pernah dijalankan.'}{' '}
          {audit &&
            !audit.complete &&
            'Server Rank Math tidak terjangkau, jadi skor ini hanya dari sebagian tes. '}
          Dari {posts.total} konten yang terbit, skor baik berarti di atas 80.
          Rank Math baru menilai konten setelah dibuka di editornya.
        </p>
        {audit && audit.problems.length > 0 && (
          <Details title={`Lihat ${audit.problems.length} masalah audit`}>
            {audit.problems.map((problem) => (
              <li key={problem.id} className="flex flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  {problem.title}
                  <Badge
                    variant={
                      problem.status === 'fail' ? 'destructive' : 'outline'
                    }
                  >
                    {problem.status === 'fail' ? 'Gagal' : 'Peringatan'}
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
          <Details title="Lihat konten dengan skor terendah">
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
          {busy ? 'Mengaudit…' : 'Jalankan audit'}
        </Button>
        {posts.fair + posts.bad > 0 && (
          <Link
            to="/sites/$siteId/seo-fix"
            params={{ siteId: String(site.id) }}
            className={cn(buttonVariants({ variant: 'outline' }))}
          >
            Perbaiki dengan Claude
          </Link>
        )}
        <Link
          to="/sites/$siteId/cleanup"
          params={{ siteId: String(site.id) }}
          className={cn(buttonVariants({ variant: 'outline' }))}
        >
          Rapikan konten
        </Link>
        <ButtonLink href={`${site.url}/wp-admin/admin.php?page=rank-math`}>
          Buka Rank Math
        </ButtonLink>
      </CardFooter>
    </>
  )
}
