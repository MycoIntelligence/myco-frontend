'use client'

import {useEffect, useState} from 'react'
import {useReducedMotion} from 'motion/react'
import {PilotLink, SiteHeader, SiteFooter} from './home-sections'
import {SmoothCursor} from './smooth-cursor'
import {DitherFlow} from './dither-flow'

const tocSections = [
  {id: 'at-a-glance', label: 'At a glance'},
  {id: 'finding-accuracy', label: 'Finding accuracy'},
  {id: 'review-workflows', label: 'Review workflows'},
  {id: 'review-gaps', label: 'Where reviews miss things'},
  {id: 'compare-on-your-code', label: 'How to evaluate'},
  {id: 'which-reviewer', label: 'Which fits your team?'},
] as const

// Actual word count of the comparison cards and article body (~540 words -> 3 min read at 200 wpm).
const ESTIMATED_READ_TIME = '3 min read'

type CellValue =
  | { kind: 'check'; label?: string }
  | { kind: 'cross'; label?: string }
  | { kind: 'text'; text: string }

type ComparisonRow = {
  feature: string
  coderabbit: CellValue
  myco: CellValue
}

type ComparisonCategory = {
  category: string
  rows: ComparisonRow[]
}

const comparisonMatrix: ComparisonCategory[] = [
  {
    category: 'Code Review',
    rows: [
      {
        feature: 'Pull request summaries',
        coderabbit: { kind: 'check' },
        myco: { kind: 'text', text: 'Findings-focused' },
      },
      {
        feature: 'Inline review comments',
        coderabbit: { kind: 'check' },
        myco: { kind: 'check' },
      },
      {
        feature: 'Suggested fixes',
        coderabbit: { kind: 'check' },
        myco: { kind: 'text', text: 'Line & evidence' },
      },
      {
        feature: 'Code review context',
        coderabbit: { kind: 'text', text: 'PR & configured repos' },
        myco: { kind: 'text', text: 'PR, specs & repos' },
      },
    ],
  },
  {
    category: 'Engineering Intelligence',
    rows: [
      {
        feature: 'Feature requirement validation',
        coderabbit: { kind: 'text', text: 'Linked Jira AC' },
        myco: { kind: 'check' },
      },
      {
        feature: 'Cross-repository regression analysis',
        coderabbit: { kind: 'text', text: 'When configured' },
        myco: { kind: 'check' },
      },
      {
        feature: 'Repository context',
        coderabbit: { kind: 'check' },
        myco: { kind: 'check' },
      },
      {
        feature: 'Exact code-line evidence',
        coderabbit: { kind: 'check' },
        myco: { kind: 'check' },
      },
      {
        feature: 'Evidence-backed findings',
        coderabbit: { kind: 'text', text: 'Inline findings' },
        myco: { kind: 'check' },
      },
    ],
  },
  {
    category: 'Integrations',
    rows: [
      {
        feature: 'GitHub integration',
        coderabbit: { kind: 'check' },
        myco: { kind: 'check' },
      },
      {
        feature: 'Jira integration',
        coderabbit: { kind: 'check' },
        myco: { kind: 'check' },
      },
      {
        feature: 'Slack notifications',
        coderabbit: { kind: 'text', text: 'See vendor docs' },
        myco: { kind: 'check' },
      },
      {
        feature: 'Custom integrations',
        coderabbit: { kind: 'text', text: 'See vendor docs' },
        myco: { kind: 'check' },
      },
    ],
  },
]

function MatrixCell({value, product}: {value: CellValue; product: string}) {
  if (value.kind === 'check') {
    return (
      <span className="matrix-badge matrix-badge--check" aria-label={value.label || `${product}: Supported`}>
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="m3.5 8.2 2.8 2.8 6.2-6.2" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    )
  }
  if (value.kind === 'cross') {
    return (
      <span className="matrix-badge matrix-badge--cross" aria-label={value.label || `${product}: Not supported`}>
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M4.5 4.5 11.5 11.5M11.5 4.5l-7 7" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
        </svg>
      </span>
    )
  }
  return <span className="matrix-text">{value.text}</span>
}

function ComparisonCards() {
  return <section className="comparison-overview" id="at-a-glance" aria-labelledby="comparison-overview-title">
    <div className="comparison-intro">
      <h2 id="comparison-overview-title">PR review at a glance</h2>
      <p>How CodeRabbit and Myco compare across code review, engineering intelligence, and workflow integrations. Unverified competitor details are noted rather than assumed.</p>
    </div>
    <div className="comparison-table-wrap" role="region" aria-labelledby="comparison-overview-title" tabIndex={0}>
      <table className="comparison-matrix">
        <thead>
          <tr>
            <th scope="col" className="matrix-col-feature">Feature / Capability</th>
            <th scope="col" className="matrix-col-product">
              <span className="matrix-product-head">
                <img src="/marketing/coderabbit.png" alt="" width={24} height={24} />
                <span>CodeRabbit</span>
              </span>
            </th>
            <th scope="col" className="matrix-col-product matrix-col-myco">
              <span className="matrix-product-head">
                <img src="/marketing/myco-mark.png" alt="" width={24} height={24} />
                <span>Myco</span>
              </span>
            </th>
          </tr>
        </thead>
        {comparisonMatrix.map(({category, rows}) => (
          <tbody key={category}>
            <tr className="matrix-category-row">
              <th scope="colgroup" colSpan={3}>{category}</th>
            </tr>
            {rows.map(({feature, coderabbit, myco}) => (
              <tr key={feature} className="matrix-row">
                <th scope="row" className="matrix-feature-cell">{feature}</th>
                <td className="matrix-value-cell"><MatrixCell value={coderabbit} product="CodeRabbit" /></td>
                <td className="matrix-value-cell matrix-col-myco"><MatrixCell value={myco} product="Myco" /></td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
    <p className="comparison-scroll-hint" aria-hidden="true">Swipe horizontally to compare columns</p>
  </section>
}

function Comparison() {
  const [activeId, setActiveId] = useState<string>(tocSections[0].id)
  const [mobileTocOpen, setMobileTocOpen] = useState(false)
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    const els = tocSections
      .map(({id}) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null)
    if (els.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible.length > 0) {
          setActiveId(visible[0].target.id)
        }
      },
      {rootMargin: '-110px 0px -60% 0px', threshold: 0}
    )

    els.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [])

  function handleTocClick(event: React.MouseEvent<HTMLAnchorElement>, id: string) {
    const target = document.getElementById(id)
    if (!target) return
    event.preventDefault()
    setActiveId(id)
    setMobileTocOpen(false)
    target.scrollIntoView({behavior: reduceMotion ? 'auto' : 'smooth', block: 'start'})
    window.history.replaceState(null, '', `#${id}`)
  }

  return <main className="blog-main comparison-main">
    <article className="blog-article">
      <DitherFlow className="blog-dither-flow">
        <header className="blog-heading">
          <div className="blog-meta" aria-label="Article details">
            <span className="blog-category">Comparison</span>
            <span className="blog-meta-sep" aria-hidden="true">·</span>
            <span className="blog-read-time">{ESTIMATED_READ_TIME}</span>
          </div>
          <h1>Myco vs CodeRabbit</h1>
          <p>CodeRabbit and Myco both review pull requests in GitHub. Myco checks whether the change meets your product requirements, follows what could break across repositories, and shows the exact line behind each finding.</p>
          <div className="blog-hero-actions">
            <PilotLink/>
          </div>
        </header>
      </DitherFlow>
      <ComparisonCards />
      <div className="blog-reading-layout">
      <nav className="blog-contents" aria-label="On this page">
        <span className="blog-contents-label">On this page</span>
        <button
          type="button"
          className="blog-contents-toggle"
          aria-expanded={mobileTocOpen}
          aria-controls="blog-toc-links"
          onClick={() => setMobileTocOpen((prev) => !prev)}
        >
          <span>On this page</span>
          <svg width="14" height="14" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path d="m3 4.5 3 3 3-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <div id="blog-toc-links" className={`blog-contents-links${mobileTocOpen ? ' is-open' : ''}`}>
          {tocSections.map(({id, label}) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={activeId === id ? 'true' : undefined}
              className={activeId === id ? 'is-active' : undefined}
              onClick={(e) => handleTocClick(e, id)}
            >
              {label}
            </a>
          ))}
        </div>
      </nav>
      <div className="blog-body">

      <section id="finding-accuracy">
        <h2>How many findings hold up?</h2>
        <p>Every finding asks an engineer to stop and check it. A useful bug report names the behavior that would change, points to the line responsible, and gives the author enough evidence to verify it before merging.</p>
        <p>Engineers who switched from CodeRabbit to Myco tell us they value the accuracy of the bugs Myco flags. To see what that means on your code, compare which findings your team confirms, which it dismisses, and how long it takes to decide.</p>
      </section>

      <section id="review-workflows">
        <h2>How Myco and CodeRabbit review a pull request</h2>
        <p>CodeRabbit offers automated code review with PR summaries, inline findings, and suggested fixes. It can also assess linked Jira acceptance criteria and inspect related repositories when those sources are configured. <a href="https://docs.coderabbit.ai/guides/code-review-overview">CodeRabbit review documentation &#8599;</a></p>
        <p>There’s overlap with CodeRabbit on PR review. We’re building Myco as a QA layer for the feature you’re shipping. Myco checks the PR against the requirements available to the review, whether they’re captured in a ticket, PRD, meeting notes, or a Slack thread. It also traces what could break across authorized repositories. When it flags a bug, it shows you the exact line and why it matters.</p>
        <p>We’re building toward using that same context to automate tests and help engineers catch and explain failures in staging and production.</p>
      </section>

      <section id="review-gaps">
        <h2>Where automated reviews can miss things</h2>
        <div className="blog-review-gaps">
          <div>
            <h3>The requirement lives outside the pull request</h3>
            <p>CodeRabbit can check acceptance criteria when the linked Jira issue is available to the review. A change can look valid on its own when that context is missing. Myco checks the implementation against the requirements your team captured and explains where the behavior diverges.</p>
          </div>
          <div>
            <h3>The impact is in another repository</h3>
            <p>CodeRabbit can examine linked repositories, and the context it sees depends on that setup. Myco follows the change into authorized repositories and points to the affected consumer when it finds a regression. That gives the author a concrete place to check before merging.</p>
          </div>
          <div>
            <h3>A comment takes longer to verify than to read</h3>
            <p>A plausible warning can send an engineer looking for a bug that isn’t there. Myco focuses its findings on the line responsible, the behavior that would change, and the evidence the author can use to check it.</p>
          </div>
        </div>
      </section>

      <section id="compare-on-your-code">
        <h2>Run both reviews on a PR your team knows</h2>
        <p>Choose a change with an explicit acceptance criterion or a dependency in another repository. A PR with a known issue gives you something concrete to check. A routine PR helps you see how much attention the review asks for on an ordinary day.</p>
        <ol>
          <li><strong>Match the inputs.</strong> Use the same commit and provide the same requirements and relevant repository context wherever possible. Record any difference in what each reviewer could see.</li>
          <li><strong>Verify the finding with a maintainer.</strong> For each issue, check the cited code and reproduce the behavior where practical. Record confirmed bugs, incorrect claims, and feedback your team considers out of scope. Count duplicate reports of the same bug once, then mark which findings would change what you merge.</li>
          <li><strong>Measure the follow-up.</strong> Include time spent confirming good findings, investigating unclear ones, and dismissing incorrect ones. Track findings either reviewer missed when your team already knows the issue exists.</li>
        </ol>
      </section>

      <section id="which-reviewer">
        <h2>Which reviewer fits your team?</h2>
        <p>If your priorities are PR summaries, inline comments, and suggested fixes in GitHub, evaluate CodeRabbit on the review workflow your team uses every day. If engineers still need to dig through product requirements or ask another team what a change might break, try Myco on a PR that required that work. The comparison is most useful when you can name a finding that changed what you shipped or made the issue easier to verify.</p>
      </section>

      </div>
      </div>
    </article>
  </main>
}

export default function Blog() {
  const reduceMotion = useReducedMotion()
  return <>
    {!reduceMotion && <SmoothCursor />}
    <SiteHeader blogPage />
    <Comparison />
    <SiteFooter blogPage />
  </>
}
