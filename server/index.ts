import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { app } from './app.ts'
import { startMonitor } from './monitor.ts'

const root = fileURLToPath(new URL('../dist', import.meta.url))
app.use('*', serveStatic({ root }))
app.get('*', serveStatic({ root, path: 'index.html' }))

const port = Number(process.env.PORT ?? 8787)
// Only this computer may connect: the app has no login.
serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, () => {
  console.log(`WP Manage: http://localhost:${port}`)
  // Not earlier: when the app runs already, the port is taken and this one stops. It
  // would take the work of the other one for interrupted.
  startMonitor()
})
