// Runs once when the Next.js server starts. Next.js 15 enables this by default.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const {logPostHogEvent, shutdownPostHogLogs} = await import('./lib/posthog-logs')
  // Emit and move on: never wait on log delivery before the app serves.
  logPostHogEvent('info', 'server_started', {runtime: 'nodejs'})
  // Flush only at shutdown.
  const shutdown = () => {
    void shutdownPostHogLogs()
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
}
