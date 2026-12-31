import {
  createRootRoute,
  Link,
  Outlet,
  useMatch,
  useParams,
} from '@tanstack/react-router'
import { cn } from 'cn'
import {
  ArchiveIcon,
  HouseIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
} from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { toggleTheme } from '@/theme'

export const Route = createRootRoute({ component: Root })

const PAGES = [
  { to: '/sites/$siteId', label: 'Dashboard' },
  { to: '/sites/$siteId/updates', label: 'Updates' },
  { to: '/sites/$siteId/prompt', label: 'Prompt' },
  { to: '/sites/$siteId/seo', label: 'SEO' },
] as const

/** Only for sites that have the plugin. */
const PLUGIN_PAGES = [
  { to: '/sites/$siteId/turnau', label: 'Turnau', mainFile: 'turnau.php' },
  {
    to: '/sites/$siteId/shortsmith',
    label: 'Shortsmith',
    mainFile: 'shortsmith.php',
  },
  {
    to: '/sites/$siteId/database',
    label: 'Database',
    mainFile: 'advanced-db-cleaner.php',
  },
] as const

/** Only an icon on a phone, where the menu has little room. */
const TOOLS = [
  { to: '/sites/$siteId/backup', label: 'Backup', Icon: ArchiveIcon },
  { to: '/sites/$siteId/settings', label: 'Settings', Icon: SettingsIcon },
] as const

function Root() {
  const { siteId } = useParams({ strict: false })
  const site = useMatch({ from: '/sites/$siteId', shouldThrow: false })
  const installed = site?.loaderData?.contentPlugins ?? []
  const pages = [
    ...PAGES,
    ...PLUGIN_PAGES.filter(({ mainFile }) => installed.includes(mainFile)),
  ]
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
              className="ml-auto flex flex-wrap justify-end py-1"
            >
              {pages.map(({ to, label }) => (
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
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Switch between light and dark mode"
            title="Switch between light and dark mode"
            onClick={toggleTheme}
          >
            <SunIcon className="hidden dark:block" />
            <MoonIcon className="dark:hidden" />
          </Button>
        </div>
      </header>
      <main className="min-h-0 flex-1">
        <Outlet />
      </main>
    </div>
  )
}
