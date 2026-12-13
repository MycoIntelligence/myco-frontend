import {BetaRequest} from './beta-request'
import {DitherFlow} from './dither-flow'
import {FeatureIllustration} from './review-illustration'
import {ProductionDemo} from './production-demo'
import {PreProdDemo} from './quality-demos'

const staging = {
  title: 'Try the customer workflow',
  emphasis: 'before you ship it',
  intro: 'We’re building a way to turn a requirement into a check your team can run in staging. Start with a workflow you’d usually test by hand.',
  problem: 'The first real checkout shouldn’t happen after deploy',
  problemCopy: [
    'The checkout PR is approved. Billing’s tests pass. The release owner asks, “Has anyone tried applying a discount, leaving checkout, and coming back?”',
    'Now someone has to find a test account, set up a cart, run the flow, and check what billing recorded. If it fails, the developer needs enough detail to reproduce it. That’s the work Myco is designed to make repeatable.',
  ],
  example: 'Checkout resumes. The receipt shows the full price',
  exampleCopy: [
    'Say the requirement is that a valid discount should stay applied when a customer returns to checkout. Start with a $100 cart and apply a $15 discount. Leave checkout, return to the cart, and complete the purchase with a test payment.',
    'The confirmation, receipt, and billing record should all show $85. In this example, checkout resumes successfully, but the receipt shows $100. A useful finding tells the release owner which candidate was tested, how to repeat the failure, and where the first mismatch appeared.',
  ],
  workflow: 'What would a staging check look like?',
  steps: [
    ['Start with the behavior you agreed to ship', 'Turn the requirement into a scenario with a starting state, a sequence of actions, and an expected result.'],
    ['Run it in lightweight staging', 'The private beta is designed to run release checks in your existing staging environment. Start with a workflow your team checks by hand, using mock data and the services that workflow needs.'],
    ['Give engineering a reproducible failure', 'The planned release report shows which cases passed or failed. A failed case can include a screenshot of the UI or a relevant backend log line, so the engineer has evidence to work from when reproducing it.'],
  ],
  next: 'Start with one workflow your team checks by hand',
  nextCopy: 'Pick a journey that takes coordination to validate today, like resuming checkout, retrying a payment, or completing an approval.',
  faq: [
    ['Do we need a full copy of production?', 'The planned approach uses lightweight staging with mock data. Production-only configuration, customer-specific behavior, and deployment at production scale need their own checks.'],
    ['Can we use our existing staging environment?', 'Yes. The private beta is designed to run release checks in the staging environment your team already uses. During onboarding, we’ll work with you to identify which workflows to validate and what test data they need.'],
    ['What happens when a check fails?', 'The planned release report shows which test cases passed or failed and includes evidence where available, such as a screenshot for a UI failure or a relevant log line for a backend failure. Your engineers can use that evidence to reproduce the issue and decide whether it should block the release.'],
  ],
}

const monitoring = {
  title: 'Give on-call a place to start',
  emphasis: 'when a release changes behavior',
  intro: 'Checkout got slower after a deploy. Which change would you look at first? We’re building Myco to bring the alert and the changes that shipped into the same investigation.',
  problem: 'You know what’s broken. You’re still figuring out where to look',
  problemCopy: [
    'Checkout latency climbs after a deployment. The dashboard shows when it started. The deploy history shows what went out. To work out which change matters, on-call still has to open the merged PRs, check the affected paths, and ask who touched them.',
    'The goal for Myco is to bring that context together so the engineer can start with a change they can actually investigate.',
  ],
  example: 'Checkout got slower after the rollout',
  exampleCopy: [
    'Imagine checkout latency rises shortly after a release that changes how shipping rates are cached. Slow requests spend extra time fetching rates. That makes the cache change worth checking, and the engineer can compare cache hit rates and slow traces before and after the rollout to see whether the evidence holds up.',
    'The handoff we’re working toward would show the affected workflow, when it changed, the rollout worth inspecting, and the evidence behind the lead.',
  ],
  workflow: 'What would on-call see after a rollout?',
  steps: [
    ['Know what the release was supposed to change', 'We’re building post-deploy checks for the workflows you already validated in staging, so you can compare how they behave after a rollout.'],
    ['Put the signal next to the rollout', 'We’re looking at signals like latency, CPU and memory use, and service health. For teams that deploy several times a day, running checks after each rollout can help narrow down which release to investigate.'],
    ['Send evidence the engineer can act on', 'The goal is to show on-call what changed, when it started, and which rollout is worth checking first. If checkout slows down after a deploy, that gives the engineer a specific release and time window to investigate.'],
  ],
  next: 'Start with a release your team already investigated',
  nextCopy: 'Pick a rollout where the alert was clear but identifying the relevant change took time.',
  faq: [
    ['Which monitoring tools does Myco connect to?', 'Grafana is one of the integrations we’re offering in private beta. Tell us what your team uses today, and we’ll confirm what we can connect to during onboarding.'],
    ['How does Myco link an alert to a rollout?', 'We approach this by comparing when the issue appeared with what changed in recent deployments. If you ship several times a day, checks tied to each rollout can help narrow down which release to investigate first.'],
    ['Does Myco identify the root cause?', 'It depends on the evidence. If a checkout flow breaks after a release and the logs point to a specific error, Myco is designed to help narrow the investigation. A broad signal like a CPU spike may still need an engineer to trace the cause.'],
  ],
}

export function ReleaseStory({isMonitoring}: {isMonitoring: boolean}) {
  const story = isMonitoring ? monitoring : staging
  const illustrations = isMonitoring
    ? (['releaseIntent', 'rollout', 'alert'] as const)
    : (['scenario', 'stagingData', 'rerun'] as const)
  return <>
    <DitherFlow className="feature-hero-flow">
      <section className="feature-layout-intro pr-story-hero">
        <h1><span>{story.title}</span> <br className="feature-layout-break"/><em>{story.emphasis}</em></h1>
        <span className="feature-beta">Beta</span>
        <p>{story.intro}</p>
      </section>
    </DitherFlow>
    <section className="pr-story-section pr-story-wide-copy">
      <h2>{story.problem}</h2>
      {story.problemCopy.map(copy => <p key={copy}>{copy}</p>)}
    </section>
    <section className="pr-story-section pr-story-wide-copy">
      <h2>{story.example}</h2>
      {story.exampleCopy.map(copy => <p key={copy}>{copy}</p>)}
      <div className="feature-layout-visual">
        {isMonitoring ? <ProductionDemo/> : <>
          <h3>Staging walkthrough</h3>
          <PreProdDemo/>
        </>}
      </div>
    </section>
    <section className="pr-story-section">
      <h2>{story.workflow}</h2>
      <div className="pr-story-review-rows">
        {story.steps.map(([title, copy], index) => (
          <div className="pr-story-review-row" key={title}>
            <FeatureIllustration kind={illustrations[index]}/>
            <div>
              <h3>{title}</h3>
              <ul role="list">
                {copy.split(/(?<=\.) /).map(point => <li key={point}>{point}</li>)}
              </ul>
            </div>
          </div>
        ))}
      </div>
    </section>
    <section className="pr-story-section pr-story-closing">
      <h2>{story.next}</h2>
      <p>{story.nextCopy}</p>
      <BetaRequest feature={isMonitoring ? "Production Monitoring" : "Pre-Prod Validation"}/>
    </section>
    <section className="pr-story-section pr-story-faq" aria-labelledby="release-faq-title">
      <h2 id="release-faq-title">Frequently asked questions</h2>
      {story.faq.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
    </section>
  </>
}
