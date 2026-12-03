'use client'

import Link from 'next/link'
import {useReducedMotion} from 'motion/react'
import {DitherFlow} from './dither-flow'
import {SiteFooter,SiteHeader} from './home-sections'
import {SmoothCursor} from './smooth-cursor'

const privacyEmail='grege@mycointelligence.com'

export default function PrivacyPage(){
  const reduced=useReducedMotion()
  return <>
    {!reduced&&<SmoothCursor/>}
    <SiteHeader legalPage/>
    <main>
      <DitherFlow className="security-hero-flow">
        <section className="security-detail-hero" aria-labelledby="privacy-title">
          <h1 id="privacy-title">Privacy <em>Policy</em></h1>
          <p>How SPARKBRIDGE CONSULTANCY LLP (&ldquo;Myco&rdquo;) handles personal, account, website, and business information across our website and customer platform.</p>
          <div className="privacy-meta-bar">
            <span><strong>Operator:</strong> SPARKBRIDGE CONSULTANCY LLP (Mumbai, India)</span>
            <span>&middot;</span>
            <span><strong>Contact:</strong> <a href={`mailto:${privacyEmail}`}>{privacyEmail}</a></span>
          </div>
        </section>
      </DitherFlow>

      <div className="privacy-doc">
        <nav className="privacy-nav" aria-label="Privacy policy sections">
          <a href="#scope">Scope &amp; Role</a>
          <a href="#collection">What We Collect</a>
          <a href="#usage">How We Use It</a>
          <a href="#providers">Cookies &amp; Providers</a>
          <a href="#rights">Privacy Rights</a>
          <a href="#contact">Contact</a>
        </nav>

        <div className="privacy-stack">
          <section className="privacy-card" id="scope" aria-labelledby="scope-title">
            <h2 id="scope-title">Scope &amp; Our Role</h2>
            <p>At Myco, we recognize that source code, technical documentation, system architecture, and engineering workflows represent an organization&apos;s most valuable intellectual property. We distinguish strictly between personal/business account information and confidential Customer Data, and process information solely as described here, in customer agreements, and under applicable law. Where a separate Data Processing Agreement (&ldquo;DPA&rdquo;) governs Customer Data, that DPA takes precedence.</p>
            <p>This Policy applies to visitors on <a href="https://mycointelligence.com/">mycointelligence.com</a>, individuals requesting demos or pilots, platform users, authorized users of customer organizations, business contacts, and individuals whose details may appear in engineering workflows.</p>
            <div className="privacy-grid">
              <div className="privacy-subpanel">
                <h3>Data Controller (Website &amp; Accounts)</h3>
                <p>Myco acts as a data controller when managing our public website, customer accounts, business communications, billing records, platform security, and service administration.</p>
              </div>
              <div className="privacy-subpanel">
                <h3>Data Processor (Customer Repositories)</h3>
                <p>When processing engineering materials on behalf of an organization, Myco acts as a data processor. The customer decides which repositories and systems to connect. Detailed terms covering repository source code, AI model processing, GitHub permissions, and retention are presented in the <strong>Customer &amp; GitHub App Privacy Policy</strong> inside the Myco Dashboard during GitHub setup.</p>
              </div>
            </div>
          </section>

          <section className="privacy-card" id="collection" aria-labelledby="collection-title">
            <h2 id="collection-title">Information We Collect</h2>
            <p>We separate information needed to operate our website and customer accounts from proprietary engineering materials customers authorize inside their workspace.</p>
            <div className="privacy-grid">
              <div className="privacy-subpanel">
                <h3>Account &amp; Identity</h3>
                <ul>
                  <li>Name, organization name, and business role.</li>
                  <li>Professional email address and profile username.</li>
                  <li>Authentication and authorization identifiers.</li>
                  <li>Connected GitHub or developer-platform account IDs.</li>
                  <li>Subscription info, preferences, and admin settings.</li>
                </ul>
              </div>
              <div className="privacy-subpanel">
                <h3>Website &amp; Technical Usage</h3>
                <ul>
                  <li>IP addresses, referral URLs, and site interactions.</li>
                  <li>Browser, device, and operating system details.</li>
                  <li>Session and login timestamps.</li>
                  <li>Application errors, performance metrics, and diagnostic events.</li>
                  <li>Aggregate feature usage needed to secure and run the site.</li>
                </ul>
              </div>
            </div>
            <h3>Communications &amp; Commercial Records</h3>
            <p>When you contact us or manage an account, we also process support requests, business emails, demo or pilot inquiries, product feedback and research notes, contract and billing records, and business contact details obtained through permitted outreach. As set out in our <Link href="/terms">Terms of Use</Link>, Myco may also display a customer organization&apos;s public company name and logo across our website, customer presentations, and marketing materials solely to identify you as a customer (strictly excluding source code or confidential data), unless your organization opts out in writing via <a href={`mailto:${privacyEmail}`}>{privacyEmail}</a>.</p>
          </section>

          <section className="privacy-card" id="usage" aria-labelledby="usage-title">
            <h2 id="usage-title">How We Use &amp; Retain Account Information</h2>
            <h3>Service Administration &amp; Security</h3>
            <ul>
              <li>Authenticate users, manage workspaces, and enforce authorized permissions.</li>
              <li>Maintain service reliability and investigate technical errors or incidents.</li>
              <li>Detect unauthorized activity, prevent abuse or misuse, and meet legal obligations.</li>
            </ul>
            <h3>Operational Analytics (Strict Code Exclusion)</h3>
            <p>Myco analyzes operational telemetry such as service reliability, processing latency, aggregate feature usage, error rates, and system performance to keep improving our Services. Customer source code, confidential engineering documentation, and customer-specific derived context are never automatically included in operational analytics.</p>
            <h3>Account &amp; Business Record Retention</h3>
            <p>Account information and business records are retained only as long as necessary to administer customer relationships, satisfy contractual commitments, maintain required records, comply with law, and resolve disputes.</p>
          </section>

          <section className="privacy-card" id="providers" aria-labelledby="providers-title">
            <h2 id="providers-title">Cookies &amp; Third-Party Service Providers</h2>
            <h3>Third-Party Subprocessors &amp; Legal Disclosures</h3>
            <p>Myco works with vetted third-party providers strictly limited by contractual and security obligations across: infrastructure &amp; hosting, AI inference, developer-platform integrations, logging &amp; monitoring, authentication &amp; identity, customer support &amp; communications, and payment/billing processing. Customer-configured model providers remain governed by the customer&apos;s own agreement with that provider.</p>
            <p>We only disclose information outside those boundaries when legally required, to protect service security, or during a legitimate business transaction subject to confidentiality safeguards.</p>
            <h3>Website Cookies &amp; Consent Controls</h3>
            <p>Depending on deployment, our website may use strictly necessary, functional, analytics, and marketing cookies to support core functionality, save preferences, maintain security, and measure site performance. Where law requires consent for non-essential cookies, we obtain it first. You can manage cookie preferences anytime through the website consent bar or browser settings.</p>
          </section>

          <section className="privacy-card" id="rights" aria-labelledby="rights-title">
            <h2 id="rights-title">Legal Bases, Individual Rights &amp; Global Compliance</h2>
            <h3>Legal Bases for Processing</h3>
            <ul>
              <li><strong>Contractual necessity:</strong> Providing Services, managing accounts, and fulfilling agreements.</li>
              <li><strong>Legitimate interests:</strong> Protecting security, improving reliability, communicating with business customers, and operating our business where not overridden by user rights.</li>
              <li><strong>Legal obligations &amp; Consent:</strong> Complying with statutory requirements or honoring explicit consent for specific purposes.</li>
            </ul>
            <h3>Your Privacy Rights</h3>
            <p>Subject to applicable law and Myco&apos;s processing role, you may request access to, correction of, deletion of, or a portable copy of your personal information; object to or restrict processing; withdraw consent; exercise rights regarding automated decisions; or lodge a complaint with a data protection authority.</p>
            <p>Email <a href={`mailto:${privacyEmail}`}>{privacyEmail}</a> to submit a request. We verify identity before acting and respond within statutory timeframes. For personal data inside customer-controlled repositories, we may refer requests to or assist the relevant customer organization.</p>
            <h3>International Laws, Eligibility &amp; Policy Updates</h3>
            <p>Where applicable, Myco handles personal information in compliance with the EU GDPR, UK data protection law, Indian data protection requirements, and applicable US state privacy laws, applying jurisdiction-specific safeguards where legally required.</p>
            <p><strong>Age Eligibility (18+):</strong> Myco is built strictly for professional software engineering and business use and is not directed to individuals under 18 years of age (18+). We do not knowingly solicit personal information from minors and will take prompt legal steps if notified of unintended collection.</p>
            <p><strong>Updates:</strong> We may update this Policy as our Services or legal obligations evolve, providing notice for material changes and obtaining additional consent where legally required.</p>
          </section>

          <section className="privacy-card" id="contact" aria-labelledby="contact-title">
            <h2 id="contact-title">Contact Information</h2>
            <ul>
              <li><strong>Legal Entity:</strong> SPARKBRIDGE CONSULTANCY LLP (operating as &ldquo;Myco&rdquo;)</li>
              <li><strong>Registered Address:</strong> Mumbai, India</li>
              <li><strong>Website:</strong> <a href="https://mycointelligence.com/">https://mycointelligence.com/</a></li>
              <li><strong>Privacy &amp; Data Protection / Grievance Contact:</strong> <a href={`mailto:${privacyEmail}`}>{privacyEmail}</a></li>
            </ul>
            <p>For questions about customer-controlled repositories, you may also contact the customer organization that authorized Myco. Review our <Link href="/terms">Terms of Use</Link> and <Link href="/security">Security</Link> overview.</p>
          </section>
        </div>
      </div>
    </main>
    <SiteFooter legalPage="privacy"/>
  </>
}
