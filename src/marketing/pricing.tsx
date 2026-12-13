'use client'

import {RazorpayButton} from './razorpay-button'
import {UpgradeRequestButton} from './upgrade-request'
import {useState} from 'react'
import {SiteHeader,SiteFooter} from './home-sections'
import {DitherFlow} from './dither-flow'

const trial = '14-day trial'
const monthly = 20
const yearlyMonthly = 16
const faqs = [
  ['What can I do during the trial?', 'Set up your workspace, connect a GitHub repository, and open a pull request. You can use the trial to see what Myco flags on real changes from your team.'],
  ['How much does a developer seat cost?', 'Team is $20 per developer per month when billed monthly, or $192 per developer when billed annually. That works out to $16 per month.'],
  ['When should I talk to you about Enterprise?', 'If you need to discuss configuration or support for your organization, tell us how your team works and we’ll talk through what an evaluation would look like.'],
  ['What can I use today?', 'You can review GitHub PRs and see which scenarios your tests miss. Pre-Prod Validation and Production Monitoring are in beta.'],
]

function Arrow() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h9m-4-4 4 4-4 4"/></svg>
}

function PlanFeatures({features}: {features:string[]}) {
  return <ul className="plan-features">{features.map(feature=><li key={feature}>
    <svg width="17" height="17" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3.5 8.2 2.7 2.7 6.1-6.2"/></svg>
    <span>{feature}</span>
  </li>)}</ul>
}

export default function PricingPage() {
  const [annual,setAnnual]=useState(false)
  const razorpayEnabled = process.env.NEXT_PUBLIC_RAZORPAY_ENABLED === 'true'
  return <>
    <SiteHeader pricing />
    <main className="pricing-main">
      <DitherFlow>
        <section className="pricing-intro" aria-labelledby="pricing-heading">
          <h1 id="pricing-heading">Try it on a PR first</h1>
          <p>You get 14 days to try Myco on your own code. No credit card. If you decide to upgrade, Team is $20 per developer per month when billed monthly.</p>
        </section>
      </DitherFlow>
        <section className="pricing-plans" aria-label="Myco plans">
          <fieldset className="billing-period">
            <legend className="sr">Billing period</legend>
            <label><input type="radio" name="billing" checked={!annual} onChange={()=>setAnnual(false)}/><span>Monthly</span></label>
            <label><input type="radio" name="billing" checked={annual} onChange={()=>setAnnual(true)}/><span>Annual <small>Save 20%</small></span></label>
          </fieldset>
          <div className="pricing-grid">
            <article className="plan plan-team plan-glare">
              <div className="plan-heading"><h2>Team</h2><span className="plan-trial">{trial}</span></div>
              <p className="plan-summary">For teams that want Myco to review their GitHub pull requests.</p>
              <div className="plan-price" aria-live="polite"><div><strong>${annual ? yearlyMonthly : monthly}</strong><span> / developer / month</span></div><p>{annual ? '$192 per developer, billed annually.' : 'Billed monthly.'} {razorpayEnabled ? 'Razorpay charges in INR for one developer seat.' : 'Use Upgrade to Pro to send us your request.'}</p></div>
              <PlanFeatures features={['Review on GitHub pull requests','Checks against the requirements you share and the code you authorize','14-day trial with no credit card required']}/>
              {razorpayEnabled
                ? <RazorpayButton annual={annual}>Upgrade to Pro <Arrow/></RazorpayButton>
                : <UpgradeRequestButton annual={annual}>Upgrade to Pro <Arrow/></UpgradeRequestButton>}
            </article>
            <article className="plan plan-glare">
              <div className="plan-heading"><h2>Enterprise</h2></div>
              <p className="plan-summary">For teams with specific setup or support needs.</p>
              <div className="plan-price"><div><strong>Custom</strong></div><p>We’ll work out pricing with you.</p></div>
              <PlanFeatures features={['Discuss your team’s requirements','Explore configuration and support options','Plan an evaluation around your workflow']}/>
              <a className="plan-button" href="https://calendly.com/abhishika-mycointelligence/30min">Contact Sales <Arrow/></a>
            </article>
          </div>
        </section>
        <section className="pricing-faq" aria-labelledby="pricing-faq-title">
          <h2 id="pricing-faq-title">Questions about pricing</h2>
          <div>
            {faqs.map(([question,answer])=><details key={question}><summary>{question}<span aria-hidden="true">+</span></summary><p>{answer}</p></details>)}
          </div>
        </section>
    </main>
    <SiteFooter pricing />
  </>
}
