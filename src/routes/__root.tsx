import {
  createRootRoute,
  Link,
  Outlet,
  useParams,
} from '@tanstack/react-router'
import { cn } from 'cn'
import { buttonVariants } from '@/components/ui/button'

export const Route = createRootRoute({ component: Root })

const PAGES = [
  { to: '/', label: 'Dashboard' },
  { to: '/sites/$siteId', label: 'Situs' },
  { to: '/sites/$siteId/prompt', label: 'Prompt' },
  { to: '/sites/$siteId/settings', label: 'Pengaturan' },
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
              'whitespace-nowrap font-semibold',
              // The menu needs the room, and has its own link to this page.
              siteId && 'max-sm:hidden',
            )}
          >
            WP Manage
          </Link>
          {siteId && (
            <nav aria-label="Menu situs" className="flex sm:gap-1">
              {PAGES.map(({ to, label }) => (
                <Link
                  key={to}
                  to={to}
                  params={{ siteId }}
                  className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                  activeOptions={{ exact: true, includeSearch: false }}
                  activeProps={{ className: 'bg-muted' }}
                >
                  {label}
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
