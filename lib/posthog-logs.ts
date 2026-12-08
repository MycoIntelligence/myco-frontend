// Server-only PostHog log export (OpenTelemetry OTLP over HTTP).
//
// This is a dedicated logger: only lines emitted through logPostHogEvent() are
// exported. The app's existing console output and loggers are not attached.
// To route existing logging here too, call logPostHogEvent() from that code
// (for example from a console.error wrapper).
import {BatchLogRecordProcessor, LoggerProvider} from '@opentelemetry/sdk-logs'
import type {Logger} from '@opentelemetry/api-logs'
import {SeverityNumber} from '@opentelemetry/api-logs'
import {OTLPLogExporter} from '@opentelemetry/exporter-logs-otlp-http'
import {resourceFromAttributes} from '@opentelemetry/resources'

const SERVICE_NAME = 'veldt-marketing'
const SHUTDOWN_WAIT_MS = 3000

type LogSeverity = 'info' | 'warn' | 'error'
type LogAttributes = Record<string, string | number | boolean>

const SEVERITY: Record<LogSeverity, {number: SeverityNumber; text: string}> = {
  info: {number: SeverityNumber.INFO, text: 'INFO'},
  warn: {number: SeverityNumber.WARN, text: 'WARN'},
  error: {number: SeverityNumber.ERROR, text: 'ERROR'},
}

let provider: LoggerProvider | null | undefined
let logger: Logger | undefined

function warnMissing(name: string) {
  if (process.env.NODE_ENV !== 'production') {
    console.warn(`${name} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${name} is configured`)
  }
}

function getProvider(): LoggerProvider | null {
  if (provider !== undefined) return provider
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST
  if (!token || !host) {
    if (!token) warnMissing('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN')
    if (!host) warnMissing('NEXT_PUBLIC_POSTHOG_HOST')
    provider = null
    return provider
  }
  try {
    provider = new LoggerProvider({
      resource: resourceFromAttributes({'service.name': SERVICE_NAME}),
      processors: [
        new BatchLogRecordProcessor({
          exporter: new OTLPLogExporter({
            url: `${host.replace(/\/+$/, '')}/i/v1/logs`,
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            timeoutMillis: SHUTDOWN_WAIT_MS,
          }),
        }),
      ],
    })
    // Take the logger from the provider we built, not from the global logs API.
    logger = provider.getLogger(SERVICE_NAME)
  } catch {
    provider = null
  }
  return provider
}

// Emits and returns immediately; delivery happens in the background batch.
// Attributes must never carry secrets, request bodies, or user data.
export function logPostHogEvent(severity: LogSeverity, body: string, attributes: LogAttributes = {}) {
  try {
    if (!getProvider() || !logger) return
    logger.emit({
      body,
      severityNumber: SEVERITY[severity].number,
      severityText: SEVERITY[severity].text,
      attributes,
    })
  } catch {
    // Logging must never affect the app's own work.
  }
}

// Bounded, error-safe flush. Call at shutdown, or from after() in a handler
// on serverless platforms where the process may freeze after the response.
export async function flushPostHogLogs() {
  if (!provider) return
  try {
    await Promise.race([
      provider.forceFlush(),
      new Promise((resolve) => setTimeout(resolve, SHUTDOWN_WAIT_MS)),
    ])
  } catch {
    // ignore delivery errors
  }
}

export async function shutdownPostHogLogs() {
  if (!provider) return
  try {
    await Promise.race([
      provider.shutdown(),
      new Promise((resolve) => setTimeout(resolve, SHUTDOWN_WAIT_MS)),
    ])
  } catch {
    // ignore delivery errors
  }
}
