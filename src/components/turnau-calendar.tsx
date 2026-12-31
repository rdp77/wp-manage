import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { useState } from 'react'
import { type Loaded, useApi } from '@/api'
import { TextLink } from '@/components/links'
import { ErrorNote } from '@/components/page'
import { isMissing } from '@/components/report-card'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { formatMonth, formatWeekday } from '@/format'
import type {
  PluginReport,
  SiteView,
  TurnauCalendar,
  TurnauDay,
} from '../../shared/types'

const shiftMonth = (month: string, by: number) => {
  const date = new Date(`${month}-01`)
  date.setUTCMonth(date.getUTCMonth() + by)
  return date.toISOString().slice(0, 7)
}

/** What goes live in a month. Shows nothing when Turnau or the connector is missing. */
export function TurnauCalendarCard({ site }: { site: SiteView }) {
  const [chosen, setChosen] = useState('')
  const { result, reload } = useApi<PluginReport<TurnauCalendar>>(
    `/sites/${site.id}/turnau/calendar${chosen && `?month=${chosen}`}`,
  )
  if (isMissing(result, 'plugin') || isMissing(result, 'connector')) return null

  const calendar =
    result && 'data' in result && 'report' in result.data
      ? result.data.report
      : null
  const month = chosen || calendar?.month
  return (
    <Card>
      <CardHeader>
        <CardTitle>Calendar</CardTitle>
        <CardDescription>
          Posts that went live or are scheduled, and the free publishing times
          of Turnau.
          {calendar && ` Time zone of the site: ${calendar.timeZone}.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {month && (
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="outline"
              size="icon"
              aria-label="Previous month"
              onClick={() => setChosen(shiftMonth(month, -1))}
            >
              <ChevronLeftIcon />
            </Button>
            <h3 aria-live="polite" className="font-medium">
              {formatMonth(month)}
            </h3>
            <Button
              variant="outline"
              size="icon"
              aria-label="Next month"
              onClick={() => setChosen(shiftMonth(month, 1))}
            >
              <ChevronRightIcon />
            </Button>
          </div>
        )}
        <Month result={result} calendar={calendar} onRetry={reload} />
      </CardContent>
    </Card>
  )
}

function Month({
  result,
  calendar,
  onRetry,
}: {
  result: Loaded<unknown>
  calendar: TurnauCalendar | null
  onRetry: () => void
}) {
  if (result && 'error' in result)
    return <ErrorNote onRetry={onRetry}>{result.error}</ErrorNote>
  if (!calendar)
    return (
      <div role="status" aria-label="Loading calendar">
        <Skeleton className="h-64" />
      </div>
    )
  const { days, today } = calendar
  const isEmpty = days.every((day) => !day.articles.length && !day.free.length)
  // Monday is the first column.
  const column = ((new Date(days[0].date).getUTCDay() + 6) % 7) + 1
  return (
    <>
      {isEmpty && (
        <p className="text-muted-foreground text-sm">
          Nothing is planned in this month.
        </p>
      )}
      <ol className="flex flex-col gap-2 md:grid md:grid-cols-7 md:gap-1">
        {days.map((day, index) => (
          <Day
            key={day.date}
            day={day}
            isToday={day.date === today}
            column={index === 0 ? column : undefined}
          />
        ))}
      </ol>
    </>
  )
}

function Day({
  day,
  isToday,
  column,
}: {
  day: TurnauDay
  isToday: boolean
  column?: number
}) {
  const isEmpty = !day.articles.length && !day.free.length
  return (
    <li
      style={{ gridColumnStart: column }}
      aria-current={isToday ? 'date' : undefined}
      // A phone shows a list, where empty days only take space.
      className={`min-w-0 flex-col gap-2 rounded-md border p-2 text-xs md:flex md:min-h-24 ${isEmpty && !isToday ? 'hidden' : 'flex'} ${isToday ? 'border-primary' : ''}`}
    >
      <h4 className="font-medium">
        {formatWeekday(day.date)}
        {isToday && ' (today)'}
      </h4>
      {day.articles.map((article) => (
        <p key={article.id} className="wrap-anywhere">
          <span className="text-muted-foreground">
            {article.time} {article.live ? 'Live' : 'Scheduled'}
          </span>
          <br />
          <TextLink href={article.editUrl}>
            {article.title || 'Untitled'}
          </TextLink>
        </p>
      ))}
      {day.free.length > 0 && (
        <p className="text-muted-foreground">Free: {day.free.join(', ')}</p>
      )}
    </li>
  )
}
