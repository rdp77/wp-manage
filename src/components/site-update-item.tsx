import { Link } from '@tanstack/react-router'
import type { Loaded } from '@/api'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item'
import { Spinner } from '@/components/ui/spinner'
import { countUpdates, updatablePlugins, updatableThemes } from '@/site-status'
import type { SiteStatus, SiteView, UpdateItem } from '../../shared/types'

/** A site on the page that updates many sites. */
export function SiteUpdateItem({
  site,
  status,
  update,
  checked,
  disabled,
  onCheckedChange,
}: {
  site: SiteView
  status: Loaded<SiteStatus | null> | undefined
  update?: UpdateItem
  checked: boolean
  disabled: boolean
  onCheckedChange: (checked: boolean) => void
}) {
  const known = status && 'data' in status ? status.data : null
  return (
    <Item variant="outline" role="listitem">
      <ItemMedia>
        <Checkbox
          aria-label={`Select ${site.name}`}
          checked={checked}
          disabled={disabled || !known || countUpdates(known) === 0}
          onCheckedChange={onCheckedChange}
        />
      </ItemMedia>
      <ItemContent className="min-w-48">
        <ItemTitle>
          <Link
            to="/sites/$siteId/updates"
            params={{ siteId: String(site.id) }}
            className="underline-offset-4 hover:underline"
          >
            {site.name}
          </Link>
        </ItemTitle>
        <ItemDescription className="line-clamp-none">
          {describeStatus(status)}
        </ItemDescription>
        {update?.error && (
          <p className="wrap-anywhere text-destructive text-sm">
            {update.error}
          </p>
        )}
      </ItemContent>
      <ItemActions>{update && <StateBadge {...update} />}</ItemActions>
    </Item>
  )
}

function describeStatus(status: Loaded<SiteStatus | null> | undefined) {
  if (!status) return 'Checking…'
  if ('error' in status) return `Check failed. ${status.error}`
  if (!status.data) return 'WP Manage Connector is not active on this site.'
  const updates = [
    ...updatablePlugins(status.data),
    ...updatableThemes(status.data),
  ].map(({ name, newVersion }) => `${name} ${newVersion}`)
  const { newVersion } = status.data.core
  if (newVersion) updates.push(`WordPress ${newVersion}`)
  return updates.join(', ') || 'Up to date.'
}

const STATES = {
  waiting: { label: 'Waiting', variant: 'outline' },
  running: { label: 'Updating', variant: 'outline' },
  done: { label: 'Done', variant: 'secondary' },
  failed: { label: 'Failed', variant: 'destructive' },
  skipped: { label: 'Skipped', variant: 'outline' },
} as const

function StateBadge({ state, step }: UpdateItem) {
  const { label, variant } = STATES[state]
  return (
    <Badge variant={variant}>
      {state === 'running' && <Spinner data-icon="inline-start" />}
      {step ?? label}
    </Badge>
  )
}
