import { Details } from '@/components/details'
import { TextLink } from '@/components/links'
import { SiteCheckCard } from '@/components/site-check-card'
import { Stat } from '@/components/stat'
import { formatNumber } from '@/format'
import type { PageSpeed, SiteView, SpeedReport } from '../../shared/types'

export const SpeedCheckCard = ({ site }: { site: SiteView }) => (
  <SiteCheckCard<SpeedReport>
    site={site}
    name="speed"
    title="Page speed"
    description="How quickly the home page and up to three other pages open on a phone, measured by Google PageSpeed Insights."
    feature="the page speed"
    unit="pages"
    button="Measure speed"
    empty="No results yet. Each page takes up to a minute."
  >
    {(report) =>
      report?.pages.map((page) => (
        <section key={page.url} className="flex flex-col gap-3">
          <h3 className="font-medium text-sm">
            <TextLink href={page.url}>{page.url}</TextLink>
          </h3>
          {'speed' in page ? (
            <SpeedSummary speed={page.speed} />
          ) : (
            <p className="text-destructive text-sm">{page.error}</p>
          )}
        </section>
      ))
    }
  </SiteCheckCard>
)

type Grade = { good: number; poor: number }

/** The limits that Google itself uses. */
const PAINT: Grade = { good: 2500, poor: 4000 }
const BLOCKED: Grade = { good: 200, poor: 600 }
const SHIFT: Grade = { good: 0.1, poor: 0.25 }

function grade(value: number | null, { good, poor }: Grade) {
  if (value === null) return undefined
  if (value <= good) return 'Good'
  return value <= poor ? 'Needs work' : 'Poor'
}

function gradeScore(score: number) {
  if (score >= 90) return 'Good'
  return score >= 50 ? 'Needs work' : 'Poor'
}

const show = (value: number | null, format: (value: number) => string) =>
  value === null ? '-' : format(value)

function SpeedSummary({
  speed: { score, largestPaintMs, blockedMs, layoutShift, advice },
}: {
  speed: PageSpeed
}) {
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Score" value={`${score}/100`} note={gradeScore(score)} />
        <Stat
          label="Main content visible"
          value={show(
            largestPaintMs,
            (ms) =>
              `${formatNumber(ms / 1000, { maximumFractionDigits: 1 })} s`,
          )}
          note={grade(largestPaintMs, PAINT)}
        />
        <Stat
          label="Frozen while loading"
          value={show(blockedMs, (ms) => `${formatNumber(Math.round(ms))} ms`)}
          note={grade(blockedMs, BLOCKED)}
        />
        <Stat
          label="Layout shift"
          value={show(layoutShift, (shift) =>
            formatNumber(shift, { maximumFractionDigits: 2 }),
          )}
          note={grade(layoutShift, SHIFT)}
        />
      </dl>
      {advice.length > 0 && (
        <Details title="Show what helps most">
          {advice.map(({ title, detail }) => (
            <li key={title} className="flex flex-col">
              {title}
              <span className="text-muted-foreground">{detail}</span>
            </li>
          ))}
        </Details>
      )}
    </>
  )
}
