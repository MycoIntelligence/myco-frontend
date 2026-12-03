'use client'

import Link from 'next/link'
import {useReducedMotion} from 'motion/react'
import {contactEmail} from './contact-email'
import {DitherFlow} from './dither-flow'
import {SiteFooter,SiteHeader} from './home-sections'
import {SmoothCursor} from './smooth-cursor'

const summaryCards=[
  {
    icon:'lock',
    title:'Strict Data Minimization',
    copy:'Myco processes only the account, repository, billing, and security details needed to operate code reviews and protect workspaces.',
  },
  {
    icon:'lifecycle',
    title:'No Full-Repo Archiving',
    copy:'Myco accesses authorized repository diffs only to run active analysis and does not store full source archives or train Myco models on your code.',
  },
  {
    icon:'boundary',
    title:'Essential Cookies Only',
    copy:'We use strictly necessary session and verification cookies to keep your workspace authenticated — never behavioral ad trackers.',
  },
] as const

const iconPaths={
  lock:'M7 10V7a5 5 0 1 1 10 0v3M5 10h14v11H5zM12 14v3',
  lifecycle:'M4 12a8 8 0 0 1 14-5.3M20 4v4h-4M20 12a8 8 0 0 1-14 5.3M4 20v-4h4',
  boundary:'M12 3 5 6v5c0 4 3 7 7 10 4-3 7-6 7-10V6l-7-3Zm-3 9 2 2 4-4',
}

export default function PrivacyPage(){
  const reduced=useReducedMotion()
  return <>
    {!reduced&&<SmoothCursor/>}
    <SiteHeader legalPage/>
    <main>
      <DitherFlow className="security-hero-flow">
        <section className="security-detail-hero" aria-labelledby="privacy-title">
          <h1 id="privacy-title">Privacy <em>Policy</em></h1>
          <p>Effective December 2, 2026. How Myco collects, uses, protects, and retains account, repository, and security information.</p>
        </section>
      </DitherFlow>
      <div className="security-detail">
        <div className="security-detail-principles">
          {summaryCards.map(({icon,title,copy})=><section key={title}>
            <div style={{width:56,height:56,display:'grid',placeItems:'center',border:'1px solid #2b415a',borderRadius:12,background:'#132032',color:'var(--blue)',marginBottom:16}}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={iconPaths[icon]}/>
              </svg>
            </div>
            <h2>{title}</h2>
            <p>{copy}</p>
          </section>)}
        </div>

        <section className="security-detail-section" aria-labelledby="privacy-collect-title">
          <div className="security-detail-lead">
            <h2 id="privacy-collect-title">Information We Collect</h2>
            <p>Categories of data processed when you visit Myco, register for a workspace, or connect GitHub repositories.</p>
          </div>
          <dl className="security-detail-permissions">
            <div>
              <dt>Account & Contact Data</dt>
              <dd>Your name, email address, organization name, team seat assignments, authentication verification records, contact/demo inquiry details, and federated profile information when signing in via Google.</dd>
            </div>
            <div>
              <dt>Repository & Review Context</dt>
              <dd>Authorized repository identifiers, pull request metadata, generated review findings (such as file paths, line numbers, root-cause summaries, and suggested fixes), and workspace configuration settings. Code diffs are read during review execution rather than stored as full repository archives.</dd>
            </div>
            <div>
              <dt>Security, Device & Network Telemetry</dt>
              <dd>Connection metadata (such as request IP addresses and rate-limiting counters), authentication timestamps, and non-reversible cryptographic browser/device configuration identifiers generated solely for account protection, fraud mitigation, and fair trial eligibility.</dd>
            </div>
            <div>
              <dt>Billing & Subscription Records</dt>
              <dd>Plan tier, seat quantity, invoice references, and payment confirmation status. Card and banking credentials are handled directly by our payment processor and never stored on Myco servers.</dd>
            </div>
          </dl>
        </section>

        <section className="security-detail-section" aria-labelledby="privacy-use-title">
          <div className="security-detail-lead">
            <h2 id="privacy-use-title">How We Use Your Information</h2>
            <p>We process collected data solely for legitimate operational, contractual, and platform-security purposes.</p>
          </div>
          <dl className="security-detail-permissions">
            <div>
              <dt>Service Delivery</dt>
              <dd>Provisioning Customer Portal workspaces, delivering automated pull request reviews, managing authorized team seats, and syncing GitHub App permissions.</dd>
            </div>
            <div>
              <dt>Authentication & Support</dt>
              <dd>Sending one-time verification codes, password reset emails, trial notifications, and responding to engineering or billing inquiries.</dd>
            </div>
            <div>
              <dt>Abuse & Fraud Prevention</dt>
              <dd>Detecting automated credential stuffing, enforcing rate limits, preventing duplicate free-trial circumvention, and preserving overall service availability for all teams.</dd>
            </div>
          </dl>
        </section>

        <section className="security-detail-section" aria-labelledby="privacy-cookies-title">
          <div className="security-detail-lead">
            <h2 id="privacy-cookies-title">Cookies & Browser Storage</h2>
            <p>Myco relies exclusively on essential cookies and local session state necessary for secure operation.</p>
          </div>
          <dl className="security-detail-permissions">
            <div>
              <dt>Authentication & Security Cookies</dt>
              <dd>Encrypted, strictly necessary session cookies and short-lived HttpOnly verification cookies keep you signed in securely across page loads and complete OTP checks without exposing tokens to third-party scripts.</dd>
            </div>
            <div>
              <dt>Local Session Storage</dt>
              <dd>The Customer Portal and dashboard store active workspace identifiers, UI theme state, and notice acknowledgments locally in your browser so your workspace behaves reliably.</dd>
            </div>
            <div>
              <dt>Zero Ad Tracking</dt>
              <dd>Myco does not sell personal information, run third-party advertising networks, or drop cross-site marketing cookies.</dd>
            </div>
          </dl>
        </section>

        <section className="security-detail-section" aria-labelledby="privacy-processors-title">
          <div className="security-detail-lead">
            <h2 id="privacy-processors-title">Processors, Retention & Rights</h2>
            <p>Key infrastructure partners and how you can exercise your data rights at any time.</p>
          </div>
          <dl className="security-detail-permissions">
            <div>
              <dt>Infrastructure & Sub-Processors</dt>
              <dd>Myco relies on vetted service providers strictly to run core features: Supabase (database and session infrastructure), Firebase Authentication (Google sign-in federation), GitHub (authorized GitHub App events), configured AI inference providers (such as OpenAI-compatible, Anthropic, Groq, or xAI APIs for automated pull request analysis), Resend (verification and inquiry emails), Razorpay (billing and checkout), and optional Jira integrations when enabled by your workspace administrator.</dd>
            </div>
            <div>
              <dt>Retention Policy</dt>
              <dd>Account, billing, review findings, and workspace configuration records are retained while your organization remains active or as required by law. Non-reversible cryptographic security and trial-eligibility hashes are retained as reasonably necessary to enforce fair trial limits and protect platform integrity.</dd>
            </div>
            <div>
              <dt>Your Privacy Rights</dt>
              <dd>Depending on your region, you may request access to, correction of, or deletion of your personal account records by emailing <a href={`mailto:${contactEmail}`} style={{color:'var(--blue)',textDecoration:'underline'}}>{contactEmail}</a> (subject to retaining minimal security records required for abuse prevention or legal compliance). Please review our <Link href="/terms/" style={{color:'var(--blue)',textDecoration:'underline'}}>Terms of Use</Link> alongside this policy.</dd>
            </div>
          </dl>
        </section>
      </div>
    </main>
    <SiteFooter legalPage="privacy"/>
  </>
}
