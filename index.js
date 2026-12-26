import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

export const name = 'dsh-session-batch-entry'

/**
 * Start the local session batch manager HTTP server when the plugin loads.
 * The browser tab in the sidebar then opens http://127.0.0.1:18765/.
 */
export function apply(ctx) {
  const { startServer } = require('./server.cjs')
  let handle
  const starting = startServer().then((h) => {
    handle = h
    ctx.logger?.info?.('session-batch-entry: http://127.0.0.1:' + h.port + (h.alreadyRunning ? ' (already running)' : ''))
    return h
  }).catch((error) => {
    ctx.logger?.warn?.('session-batch-entry: ' + (error && error.stack || error))
  })
  ctx.effect(() => () => {
    starting.then(() => handle?.close?.()).catch(() => {})
  }, 'dsh-session-batch-entry: local server')
}
