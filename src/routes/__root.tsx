import {
  createRootRoute,
  Link,
  Outlet,
  useParams,
} from '@tanstack/react-router'
import { cn } from 'cn'
import { ArchiveIcon, HouseIcon, SettingsIcon } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'

export const Route = createRootRoute({ component: Root })

const PAGES = [
  { to: '/sites/$siteId', label: 'Dashboard' },
  { to: '/sites/$siteId/updates', label: 'Updates' },
  { to: '/sites/$siteId/prompt', label: 'Prompt' },
  { to: '/sites/$siteId/seo', label: 'SEO' },
  { to: '/sites/$siteId/turnau', label: 'Turnau' },
  { to: '/sites/$siteId/shortsmith', label: 'Shortsmith' },
] as const

/** Only an icon on a phone, where the menu has little room. */
const TOOLS = [
  { to: '/sites/$siteId/backup', label: 'Backup', Icon: ArchiveIcon },
  { to: '/sites/$siteId/settings', label: 'Settings', Icon: SettingsIcon },
] as const

function Root() {
  const { siteId } = useParams({ strict: false })
  return (
    <div className="flex h-dvh flex-col">
      <header className="shrink-0 border-b">
        <div className="mx-auto flex min-h-14 max-w-4xl items-center justify-between gap-2 px-4 md:px-8">
          <Link
            to="/"
            className={cn(
              buttonVariants({ variant: 'ghost', size: 'sm' }),
              // The menu of a site needs the room on a phone.
              siteId && 'max-sm:px-1.5',
            )}
          >
            <HouseIcon data-icon="inline-start" />
            <span className={cn(siteId && 'max-sm:sr-only')}>All sites</span>
          </Link>
          {siteId && (
            <nav
              aria-label="Site menu"
              className="flex flex-wrap justify-end py-1 sm:gap-1"
            >
              {PAGES.map(({ to, label }) => (
                <Link
                  key={to}
                  to={to}
                  params={{ siteId }}
                  className={cn(
                    buttonVariants({ variant: 'ghost', size: 'sm' }),
                    'max-sm:px-2',
                  )}
                  activeOptions={{ exact: true, includeSearch: false }}
                  activeProps={{ className: 'bg-muted' }}
                >
                  {label}
                </Link>
              ))}
              {TOOLS.map(({ to, label, Icon }) => (
                <Link
                  key={to}
                  to={to}
                  params={{ siteId }}
                  aria-label={label}
                  className={cn(
                    buttonVariants({ variant: 'ghost', size: 'sm' }),
                    'max-sm:px-1.5',
                  )}
                  activeProps={{ className: 'bg-muted' }}
                >
                  <Icon data-icon="inline-start" />
                  <span className="max-sm:hidden">{label}</span>
                </Link>
              ))}
            </nav>
          )}
        </div>
      </header>
      <main className="min-h-0 flex-1">
        <Outlet />
      </main>
    </div>
  )
}
