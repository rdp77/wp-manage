import { createRootRoute, Outlet } from '@tanstack/react-router'
import { api } from '@/api'
import { AppSidebar } from '@/components/app-sidebar'
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import type { SiteView } from '../../shared/types'

export const Route = createRootRoute({
  loader: () => api<SiteView[]>('GET', '/sites'),
  component: Root,
})

function Root() {
  return (
    <SidebarProvider className="h-dvh">
      <AppSidebar sites={Route.useLoaderData()} />
      <SidebarInset className="min-w-0">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4 md:hidden">
          <SidebarTrigger aria-label="Buka menu" />
          <span className="font-semibold">WP Manage</span>
        </header>
        <div className="min-h-0 flex-1">
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
