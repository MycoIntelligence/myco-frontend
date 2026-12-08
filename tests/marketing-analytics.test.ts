import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

const sdk = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
  opt_out_capturing: vi.fn(),
  opt_in_capturing: vi.fn(),
  has_opted_out_capturing: vi.fn(() => false),
  identify: vi.fn(),
  reset: vi.fn(),
  get_distinct_id: vi.fn(() => 'anon-id'),
  get_property: vi.fn((_key: string): unknown => undefined),
}))
vi.mock('posthog-js', () => ({default: sdk}))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  sdk.has_opted_out_capturing.mockReturnValue(false)
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test_project')
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://analytics.example.test')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('marketing analytics', () => {
  it.each([null, 'necessary'] as const)('does not initialize before consent: %s', async choice => {
    const {updateMarketingAnalytics} = await import('@/lib/marketing-analytics')
    await updateMarketingAnalytics(choice)
    expect(sdk.init).not.toHaveBeenCalled()
  })

  it.each(['NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'NEXT_PUBLIC_POSTHOG_HOST'])('is a no-op without %s', async name => {
    vi.stubEnv(name, '')
    const {updateMarketingAnalytics} = await import('@/lib/marketing-analytics')
    await updateMarketingAnalytics('accepted')
    expect(sdk.init).not.toHaveBeenCalled()
  })

  it('initializes once with SPA pageviews and no autocapture', async () => {
    const {updateMarketingAnalytics} = await import('@/lib/marketing-analytics')
    await Promise.all([updateMarketingAnalytics('accepted'), updateMarketingAnalytics('accepted')])
    expect(sdk.init).toHaveBeenCalledTimes(1)
    expect(sdk.init).toHaveBeenCalledWith('phc_test_project', expect.objectContaining({
      api_host: 'https://analytics.example.test',
      capture_pageview: 'history_change',
      autocapture: false,
      advanced_disable_feature_flags: true,
      person_profiles: 'identified_only',
    }))
    const config = sdk.init.mock.calls[0][1]
    expect(config.advanced_disable_flags).not.toBe(true)
    expect(config.disable_session_recording).not.toBe(true)
    expect(config.sanitize_properties({
      $current_url: 'https://myco.test/login?code=secret#sso_token=secret',
      $referrer: 'https://source.test/?token=secret',
    })).toEqual({$current_url: 'https://myco.test/login', $referrer: 'https://source.test/'})
    await updateMarketingAnalytics('necessary')
    expect(sdk.opt_out_capturing).toHaveBeenCalledOnce()
  })

  it('identifies the signed-in user by id once consented, and resets on sign-out', async () => {
    const {updateMarketingAnalytics, setMarketingAnalyticsUser} = await import('@/lib/marketing-analytics')
    setMarketingAnalyticsUser({id: 'user-123', name: 'Ada'})
    expect(sdk.identify).not.toHaveBeenCalled()
    await updateMarketingAnalytics('accepted')
    expect(sdk.identify).toHaveBeenCalledWith('user-123', {name: 'Ada'})
    sdk.get_property.mockReturnValue('identified')
    setMarketingAnalyticsUser(null)
    expect(sdk.reset).toHaveBeenCalledOnce()
    sdk.get_property.mockReturnValue(undefined)
  })

  it('restores pageviews when new consent overrides a persisted SDK opt-out', async () => {
    sdk.has_opted_out_capturing.mockReturnValue(true)
    const {updateMarketingAnalytics} = await import('@/lib/marketing-analytics')
    await updateMarketingAnalytics('accepted')
    expect(sdk.opt_in_capturing).toHaveBeenCalledOnce()
    expect(sdk.capture).toHaveBeenCalledWith('$pageview')
  })

  it('honors withdrawal while the SDK import is pending', async () => {
    const {updateMarketingAnalytics} = await import('@/lib/marketing-analytics')
    const pending = updateMarketingAnalytics('accepted')
    await updateMarketingAnalytics('necessary')
    await pending
    expect(sdk.init).not.toHaveBeenCalled()
    await updateMarketingAnalytics('accepted')
    expect(sdk.init).toHaveBeenCalledOnce()
  })

  it('does not let old essential-only acknowledgement enable analytics', async () => {
    vi.stubGlobal('window', {localStorage: {getItem: vi.fn((key: string) =>
      key === 'myco_cookie_notice_ack_v1' ? 'accepted' : null)}})
    const {readCookiePreference} = await import('@/lib/cookie-consent')
    expect(readCookiePreference()).toBeNull()
  })
})
