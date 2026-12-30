import { createFileRoute, Link } from '@tanstack/react-router'
import { ChevronRightIcon, GlobeIcon, PlusIcon } from 'lucide-react'
import { api } from '@/api'
import { Page } from '@/components/page'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item'
import type { SiteView } from '../../shared/types'

export const Route = createFileRoute('/')({
  loader: () => api<SiteView[]>('GET', '/sites'),
  component: Sites,
})

function Sites() {
  const sites = Route.useLoaderData()
  const add = (
    <Button render={<Link to="/sites/new" />} nativeButton={false}>
      <PlusIcon data-icon="inline-start" />
      Tambah situs
    </Button>
  )

  if (sites.length === 0)
    return (
      <Page title="Situs WordPress">
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <GlobeIcon />
            </EmptyMedia>
            <EmptyTitle>Belum ada situs</EmptyTitle>
            <EmptyDescription>
              Tambahkan satu untuk mengatur update dan mengubah isinya lewat
              prompt.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{add}</EmptyContent>
        </Empty>
      </Page>
    )

  return (
    <Page title="Situs WordPress" actions={add}>
      <ItemGroup>
        {sites.map((site) => (
          <Item
            key={site.id}
            variant="outline"
            render={
              <Link to="/sites/$siteId" params={{ siteId: String(site.id) }} />
            }
          >
            <ItemMedia variant="icon">
              <GlobeIcon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>{site.name}</ItemTitle>
              <ItemDescription>{site.url}</ItemDescription>
            </ItemContent>
            <ItemActions>
              <ChevronRightIcon />
            </ItemActions>
          </Item>
        ))}
      </ItemGroup>
    </Page>
  )
}
