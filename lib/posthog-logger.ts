import {SeverityNumber, type Logger} from '@opentelemetry/api-logs'
import {OTLPLogExporter} from '@opentelemetry/exporter-logs-otlp-http'
import {resourceFromAttributes} from '@opentelemetry/resources'
import {BatchLogRecordProcessor, LoggerProvider} from '@opentelemetry/sdk-logs'
import {after} from 'next/server'

// Dedicated logger for PostHog Logs. Only lines emitted through emitPostHogLog()
// are exported; the app's existing console logging is intentionally left untouched.

type Level = 'info' | 'warn' | 'error'
type Attributes = Record<string, string | number | boolean>

const SEVERITY: Record<Level, SeverityNumber> = {
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
}

let provider: LoggerProvider | null | undefined
let logger: Logger | null = null

function getProvider(): LoggerProvider | null {
  if (provider !== undefined) return provider
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST
  const missing = [
    !token && 'NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN',
    !host && 'NEXT_PUBLIC_POSTHOG_HOST',
  ].filter(Boolean) as string[]
  if (missing.length > 0 || !token || !host) {
    if (process.env.NODE_ENV !== 'production') {
      for (const name of missing) {
        console.warn(`${name} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${name} is configured`)
      }
    }
    provider = null
    return provider
  }
  try {
    provider = new LoggerProvider({
      resource: resourceFromAttributes({'service.name': 'myco-frontend'}),
      processors: [
        new BatchLogRecordProcessor({
          exporter: new OTLPLogExporter({
            url: `${host.replace(/\/+$/, '')}/i/v1/logs`,
            headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
          }),
        }),
      ],
    })
    // Take the logger from the provider we built, not the global logs API.
    logger = provider.getLogger('myco-frontend-posthog')
  } catch {
    provider = null
  }
  return provider
}

/** Emit one purpose-written line to PostHog Logs. Never throws and never waits on delivery. */
export function emitPostHogLog(level: Level, body: string, attributes: Attributes = {}): void {
  try {
    if (!getProvider() || !logger) return
    logger.emit({body, severityNumber: SEVERITY[level], severityText: level.toUpperCase(), attributes})
    // Flush after the response is sent so serverless instances do not freeze with unsent logs.
    after(async () => {
      try {
        await provider?.forceFlush()
      } catch {}
    })
  } catch {}
}
