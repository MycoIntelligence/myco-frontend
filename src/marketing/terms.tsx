'use client'

import Link from 'next/link'
import {useReducedMotion} from 'motion/react'
import {contactEmail} from './contact-email'
import {DitherFlow} from './dither-flow'
import {SiteFooter,SiteHeader} from './home-sections'
import {SmoothCursor} from './smooth-cursor'

export default function TermsPage(){
  const reduced=useReducedMotion()
  return <>
    {!reduced&&<SmoothCursor/>}
    <SiteHeader legalPage/>
    <main>
      <DitherFlow className="security-hero-flow">
        <section className="security-detail-hero" aria-labelledby="terms-title">
          <h1 id="terms-title">Terms of <em>Use</em></h1>
          <p>Effective December 2, 2026. Service terms governing evaluation workspaces, GitHub integration, and paid Myco subscriptions.</p>
        </section>
      </DitherFlow>
      <div className="security-detail">
        <section className="security-detail-section" aria-labelledby="terms-access-title">
          <div className="security-detail-lead">
            <h2 id="terms-access-title">Accounts & Evaluation Trials</h2>
            <p>Fair-use rules for launching a Myco Customer Portal workspace and connecting repositories.</p>
          </div>
          <dl className="security-detail-permissions">
            <div>
              <dt>Account Eligibility</dt>
              <dd>You must provide accurate registration details and maintain control over an authorized email address or federated login to create a workspace.</dd>
            </div>
            <div>
              <dt>Free Trial Scope</dt>
              <dd>Standard evaluation trials run for 14 days and support up to 5 developer seats. To maintain fair access, free trials are limited to one evaluation per eligible device, GitHub organization, and connected repository.</dd>
            </div>
            <div>
              <dt>Anti-Circumvention</dt>
              <dd>Using disposable addresses, automated scripts, duplicate accounts, or technical workarounds to repeatedly obtain free trials is prohibited and may result in immediate workspace suspension.</dd>
            </div>
          </dl>
        </section>

        <section className="security-detail-section" aria-labelledby="terms-service-title">
          <div className="security-detail-lead">
            <h2 id="terms-service-title">Repositories, Billing & Responsibility</h2>
            <p>Clear boundaries around code ownership, automated findings, and subscription plans.</p>
          </div>
          <dl className="security-detail-permissions">
            <div>
              <dt>Customer Code Ownership</dt>
              <dd>You retain full intellectual property and ownership rights over your repositories, pull requests, and source code. You grant Myco permission solely to analyze pull requests within the scopes you authorize.</dd>
            </div>
            <div>
              <dt>Customer Logos &amp; Marketing Reference</dt>
              <dd>By using Myco on behalf of a company or organization, you grant SPARKBRIDGE CONSULTANCY LLP (&ldquo;Myco&rdquo;) a limited, non-exclusive, royalty-free right to display your organization&apos;s public company name, trademark, and logo across the Myco website, customer presentations, and marketing materials solely to identify your organization as a Myco customer. This permission applies strictly to public brand identification and never includes source code, repositories, review findings, or confidential engineering data. You may opt out or request logo removal at any time by emailing <a href={`mailto:${contactEmail}`} style={{color:'var(--blue)',textDecoration:'underline'}}>{contactEmail}</a>.</dd>
            </div>
            <div>
              <dt>Advisory Review Output</dt>
              <dd>Automated review findings are provided as engineering decision-support tools. Your team remains responsible for reviewing, testing, approving commits, and deciding what code to merge.</dd>
            </div>
            <div>
              <dt>Paid Subscriptions</dt>
              <dd>Upgrading beyond the evaluation tier unlocks higher seat limits and continued automated reviews according to your selected billing plan processed via Razorpay. Questions or enterprise agreements can be arranged through <a href={`mailto:${contactEmail}`} style={{color:'var(--blue)',textDecoration:'underline'}}>{contactEmail}</a>.</dd>
            </div>
            <div>
              <dt>Privacy & Contact</dt>
              <dd>Use of Myco is also governed by our <Link href="/privacy/" style={{color:'var(--blue)',textDecoration:'underline'}}>Privacy Policy</Link>. For support or legal notices, contact <a href={`mailto:${contactEmail}`} style={{color:'var(--blue)',textDecoration:'underline'}}>{contactEmail}</a>.</dd>
            </div>
          </dl>
        </section>
      </div>
    </main>
    <SiteFooter legalPage="terms"/>
  </>
}
