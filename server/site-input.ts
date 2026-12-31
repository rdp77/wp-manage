import { z } from 'zod'

const LOCAL_HOST =
  /^(localhost|127\.0\.0\.1|\[::1\]|.+\.(localhost|test|local))$/

const siteUrl = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const url = URL.parse(
      /^https?:\/\//i.test(value) ? value : `https://${value}`,
    )
    if (!url || url.username || url.password) {
      ctx.addIssue({
        code: 'custom',
        message: 'The site address is not valid.',
      })
      return z.NEVER
    }
    if (url.protocol === 'http:' && !LOCAL_HOST.test(url.hostname)) {
      ctx.addIssue({
        code: 'custom',
        message:
          'The site must use https, so the password is not sent unprotected.',
      })
      return z.NEVER
    }
    return (url.origin + url.pathname).replace(/\/+$/, '')
  })

const optionalText = z
  .string()
  .trim()
  .nullish()
  .transform((value) => value || null)

/** Used when the user leaves the field empty. */
export const defaultMcpUrl = (url: string) =>
  `${url}/wp-json/mcp/mcp-adapter-default-server`

export const siteInput = z
  .object({
    name: z.string().trim().max(100).default(''),
    url: siteUrl,
    username: z.string().trim().min(1, 'Enter the WordPress username.'),
    appPassword: z.string().trim().default(''),
    mcpUrl: optionalText,
    extraMcpUrl: optionalText,
  })
  .transform((site, ctx) => {
    // The application password is sent to these addresses.
    for (const key of ['mcpUrl', 'extraMcpUrl'] as const) {
      const value = site[key]
      if (value && URL.parse(value)?.origin !== new URL(site.url).origin) {
        ctx.addIssue({
          code: 'custom',
          message: 'The MCP address must be on the domain of the site.',
        })
        return z.NEVER
      }
    }
    return {
      ...site,
      name: site.name || new URL(site.url).host,
      mcpUrl: site.mcpUrl ?? defaultMcpUrl(site.url),
    }
  })
