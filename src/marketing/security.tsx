'use client'

import {SiteHeader,SiteFooter} from './home-sections'
import {DitherFlow} from './dither-flow'

const principles=[
  {icon:'boundary',title:'You pick the repositories',copy:'Myco reads the PR and the code it needs from the repositories you authorize.'},
  {icon:'lifecycle',title:'Source code stays in your environment',copy:'Source code never leaves the environment you authorize. Myco uses it during active analysis and never retains it.'},
  {icon:'readonly',title:'Your team decides what ships',copy:'Your engineers make changes, push commits, and decide what to merge.'},
] as const

export default function SecurityPage(){
  return <>
    <SiteHeader securityPage/>
    <main>
      <DitherFlow className="security-hero-flow">
        <section className="security-detail-hero" aria-labelledby="security-title">
          <h1 id="security-title">You choose what<br/> <em>Myco can review</em></h1>
          <p>Here’s what GitHub asks you to approve, where your code gets analyzed, and who can see the review.</p>
        </section>
      </DitherFlow>
      <div className="security-detail">
        <div className="security-detail-principles">
          {principles.map(({icon,title,copy})=><section key={icon}>
            <img src={`/security/security-${icon}.svg`} alt="" width="94" height="94"/>
            <h2>{title}</h2><p>{copy}</p>
          </section>)}
        </div>
        <section className="security-detail-section" id="security-access" aria-labelledby="security-access-title">
          <div className="security-detail-lead">
            <h2 id="security-access-title">What Myco can access</h2>
            <p>Here’s what each GitHub permission lets Myco do in the repositories you choose.</p>
          </div>
          <dl className="security-detail-permissions">
            <div><dt>Contents: read</dt><dd>Myco reads source code from repositories you authorize.</dd></div>
            <div><dt>Pull requests: write</dt><dd>GitHub uses this permission for inline review comments. Myco posts them when you enable that option. Source code access is read-only.</dd></div>
            <div><dt>Stays with your team</dt><dd>Updating source code, pushing commits, and deciding what to merge.</dd></div>
          </dl>
        </section>
        <section className="security-detail-section" aria-labelledby="security-data-title">
          <div className="security-detail-lead"><h2 id="security-data-title">Where do the code and findings go?</h2></div>
          <dl className="security-detail-permissions">
            <div><dt>Source code</dt><dd>Myco uses source code only for active analysis inside your authorized environment. Myco never retains it.</dd></div>
            <div><dt>Review findings</dt><dd>When comments are enabled, findings appear on the pull request with the relevant file and line, an explanation, and supporting evidence. Anyone with access to the pull request can see the comments.</dd></div>
            <div><dt>Jira issue tracking</dt><dd>If you enable Jira issue creation, Myco can open a ticket when it flags a finding as a merge blocker.</dd></div>
          </dl>
        </section>
      </div>
    </main>
    <SiteFooter securityPage/>
  </>
}
