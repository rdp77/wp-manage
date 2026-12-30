import { Link, useLocation } from '@tanstack/react-router'
import {
  GlobeIcon,
  MessageSquareIcon,
  PlusIcon,
  RefreshCwIcon,
  SettingsIcon,
} from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from '@/components/ui/sidebar'
import type { SiteView } from '../../shared/types'

const PAGES = [
  { to: '/sites/$siteId', label: 'Update', icon: RefreshCwIcon },
  { to: '/sites/$siteId/prompt', label: 'Prompt', icon: MessageSquareIcon },
  { to: '/sites/$siteId/settings', label: 'Pengaturan', icon: SettingsIcon },
] as const

export function AppSidebar({ sites }: { sites: SiteView[] }) {
  const { pathname } = useLocation()
  const { setOpenMobile } = useSidebar()
  const close = () => setOpenMobile(false)

  return (
    <Sidebar>
      <SidebarHeader>
        <Link
          to="/"
          onClick={close}
          className="flex h-8 items-center px-2 font-semibold"
        >
          WP Manage
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Situs</SidebarGroupLabel>
          <nav aria-label="Situs">
            <SidebarMenu>
              {sites.map((site) => {
                const params = { siteId: String(site.id) }
                const base = `/sites/${site.id}`
                const open =
                  pathname === base || pathname.startsWith(`${base}/`)
                return (
                  <SidebarMenuItem key={site.id}>
                    <SidebarMenuButton
                      render={
                        <Link
                          to="/sites/$siteId"
                          params={params}
                          onClick={close}
                        />
                      }
                    >
                      <GlobeIcon />
                      <span>{site.name}</span>
                    </SidebarMenuButton>
                    {open && (
                      <SidebarMenuSub>
                        {PAGES.map(({ to, label, icon: Icon }) => (
                          <SidebarMenuSubItem key={to}>
                            <SidebarMenuSubButton
                              isActive={
                                pathname ===
                                to.replace('$siteId', params.siteId)
                              }
                              render={
                                <Link to={to} params={params} onClick={close} />
                              }
                            >
                              <Icon />
                              <span>{label}</span>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    )}
                  </SidebarMenuItem>
                )
              })}
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={pathname === '/sites/new'}
                  render={<Link to="/sites/new" onClick={close} />}
                >
                  <PlusIcon />
                  <span>Tambah situs</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </nav>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  )
}
