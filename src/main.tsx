import { createRouter, RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { LoadError, Loading, NotFound } from './components/page'
import { routeTree } from './routeTree.gen'
import { startTheme } from './theme'

const router = createRouter({
  routeTree,
  defaultErrorComponent: LoadError,
  defaultPendingComponent: Loading,
  defaultPendingMs: 300,
  // Forms start with this data, and buttons stay busy until it is new.
  defaultStaleReloadMode: 'blocking',
  // Another site is another page: nothing typed or chosen for the last one may stay.
  defaultRemountDeps: ({ params }) => params,
  defaultNotFoundComponent: NotFound,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

startTheme()

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('Missing #root element')

createRoot(rootElement).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
