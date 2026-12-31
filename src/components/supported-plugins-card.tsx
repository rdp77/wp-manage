import { TextLink } from '@/components/links'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

const PLUGINS = [
  {
    name: 'WP Manage Connector',
    href: '/api/connector.zip',
    abilities:
      'Update WordPress, plugins and themes, and undo an update that breaks the site. Back up and restore the site. Edit posts and pages with Prompt. Most plugins below need it too.',
  },
  {
    name: 'MCP Adapter',
    href: 'https://github.com/WordPress/mcp-adapter',
    abilities:
      'Lets Claude work on the site through Prompt. Not needed when the site has Elementor MCP.',
  },
  {
    name: 'Elementor',
    href: 'https://wordpress.org/plugins/elementor/',
    abilities:
      'Design and edit pages with Prompt through Elementor MCP and the Atomic Editor, with a preview beside the chat.',
  },
  {
    name: 'EMCP Tools',
    href: 'https://github.com/msrbuilds/elementor-mcp',
    abilities:
      'More Elementor tools for Prompt. Enter its address as "Additional MCP" of the site.',
  },
  {
    name: 'Site Kit by Google',
    href: 'https://wordpress.org/plugins/google-site-kit/',
    abilities:
      'See clicks, top queries and top pages from Search Console, check which pages are in the Google index, and measure the page speed.',
  },
  {
    name: 'Rank Math',
    href: 'https://wordpress.org/plugins/seo-by-rank-math/',
    abilities:
      'See SEO scores and run the audit, let Claude write titles and descriptions, hide tag pages from Google, and merge similar posts.',
  },
  {
    name: 'All-In-One Security',
    href: 'https://wordpress.org/plugins/all-in-one-wp-security-and-firewall/',
    abilities:
      'See the security score, protections that are off and failed logins, and unlock IP addresses.',
  },
  {
    name: 'Turnau',
    href: 'https://github.com/rdp77/turnau',
    abilities:
      'Write articles from keywords: suggest and manage keywords, edit recipes, retry failed ones, see the calendar, and improve articles that lose clicks in Google.',
  },
  {
    name: 'Shortsmith',
    href: 'https://github.com/rdp77/shortsmith',
    abilities:
      'Write articles from YouTube Shorts: look for new videos, write, translate, schedule and publish, and see how the articles do in Google.',
  },
  {
    name: 'Advanced Database Cleaner',
    href: 'https://wordpress.org/plugins/advanced-database-cleaner/',
    abilities:
      'Clean up the database, manage its tables, options and cron jobs, and schedule the cleanup. Needs version 4 or newer.',
  },
]

/** What this app can do with each plugin it knows. */
export function SupportedPluginsCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Supported plugins</CardTitle>
        <CardDescription>
          What this app can do when a site has these plugins. Any other plugin
          can still be updated, turned on and off, and checked for known
          security problems.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-x-8 gap-y-4 text-sm md:grid-cols-2">
          {PLUGINS.map(({ name, href, abilities }) => (
            <div key={name} className="flex flex-col gap-1">
              <dt className="font-medium">
                <TextLink href={href}>{name}</TextLink>
              </dt>
              <dd className="text-muted-foreground">{abilities}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  )
}
