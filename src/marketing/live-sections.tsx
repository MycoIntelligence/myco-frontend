import {useEffect, useRef, useState} from 'react'
import {liveStyles, liveSections} from './live-section-data'
import {useTheme} from './theme-provider'

const darkFrame = `
@font-face{font-family:Geist;src:url(/marketing/Geist.woff2) format("woff2");font-weight:100 900;font-display:swap}
:root{--font-body:Geist,sans-serif;--font-display:var(--font-body);--font-serif:var(--font-body);--editorial-font:var(--font-body);--font-mono:var(--font-body)}
html,body,.App,code,pre,kbd,samp{font-family:var(--font-body)}
.integration-workflow .eyebrow,.security-editorial .eyebrow,.security-editorial__row h3,.integration-workflow .diagram-card :is(strong,p,small),.integration-workflow .diagram-engine strong{font-family:var(--font-body)!important}
:root,[data-theme="dark"]{color-scheme:dark;--bg:#090a0c;--bg-soft:#11151b;--panel:#11151b;--panel-hover:#171f2a;--panel-cool:#142132;--ink:#f6f8fc;--ink-soft:#b7c0ce;--muted:#8794a6;--border:#26313e;--border-strong:#537190;--wire:#537190;--accent:#9bcfff;--accent-dark:#b7ddff;--verify:#9bcfff}
[data-theme="light"]{color-scheme:light;--bg:#f5f7fa;--bg-soft:#ffffff;--panel:#ffffff;--panel-hover:#edf2f7;--panel-cool:#e2eef9;--ink:#172435;--ink-soft:#526477;--muted:#57697c;--border:#d8e0e9;--border-strong:#587b9d;--wire:#587b9d;--accent:#286ba5;--accent-dark:#1d5688;--verify:#286ba5}
html,body,.App{background:var(--bg)!important;color:var(--ink)!important}
#integrate::after{content:none!important}
.integration-workflow,.security-editorial{color:var(--ink)!important}
.integration-workflow__header h2,.security-editorial h2,.security-editorial h3,.integration-workflow__tool strong,.integration-workflow__repository strong{color:var(--ink)!important}
.integration-workflow__header p,.security-editorial p,.integration-workflow__tool>span,.vertical-diagram p{color:var(--ink-soft)!important}
.integration-workflow .eyebrow,.security-editorial .eyebrow,.diagram-card small{color:var(--accent)!important}
.integration-workflow__header h2,
.security-editorial__intro h2 {
  font-family: var(--font-body) !important;
  font-size: clamp(36px, 5.5vw, 64px) !important;
  font-weight: 700 !important;
  line-height: 1.03 !important;
  letter-spacing: -.064em !important;
  color: var(--ink) !important;
  margin: 0 !important;
  text-wrap: balance;
}
.integration-workflow__header h2 span:last-child,
.security-editorial__intro h2 span:last-child { color: var(--accent); }
.integration-workflow__header p,
.security-editorial__intro > p,
.security-editorial__row p {
  font-size: 17px !important;
  line-height: 1.5 !important;
  color: var(--ink-soft) !important;
}
.security-editorial__intro > p { margin: 18px 0 0; }
.security-editorial__row h3 {
  font-weight: 600;
  line-height: 1.12;
  letter-spacing: -.047em;
}
.integration-workflow__repository,.integration-workflow__logo,.integration-workflow__tool{background:var(--bg)!important}
.integration-workflow__wires path,.vertical-diagram path{stroke:var(--wire)!important}
.integration-workflow__logo img{mix-blend-mode:normal;filter:none}
.integration-workflow__repository img,.integration-workflow__tool.is-custom img,.vertical-diagram>.diagram-card img,.vertical-diagram .diagram-grid>.diagram-card:last-child img,.diagram-engine img{filter:brightness(0) saturate(100%) invert(81%) sepia(20%) saturate(1043%) hue-rotate(180deg)}
[data-theme="light"] .integration-workflow__repository img,[data-theme="light"] .integration-workflow__tool.is-custom img,[data-theme="light"] .vertical-diagram>.diagram-card img,[data-theme="light"] .vertical-diagram .diagram-grid>.diagram-card:last-child img{filter:brightness(0) saturate(100%) invert(32%) sepia(42%) saturate(900%) hue-rotate(176deg)}
[data-theme="light"] .integration-workflow__tool img[src*="github-mark"],[data-theme="light"] .diagram-grid .diagram-card img[src*="github-mark"]{filter:invert(1)}
.vertical-diagram{color:var(--ink)!important}
.vertical-diagram .diagram-card{background:var(--panel)!important;border-color:var(--border)!important;box-shadow:0 4px 16px rgba(0,0,0,.06)}
[data-theme="dark"] .vertical-diagram .diagram-card{box-shadow:0 4px 16px rgba(0,0,0,.28)}
.integration-workflow .vertical-diagram>.diagram-card{width:min(100%,250px)!important;margin-inline:auto!important;text-align:center}
.integration-workflow .vertical-diagram>.diagram-card .diagram-icon{display:block;margin:0 auto 6px!important}
.diagram-engine{padding-bottom:2px}
.diagram-engine img{filter:none;background:var(--panel-cool)!important;border-color:var(--border-strong)!important;object-fit:contain}
#security>.security-editorial{row-gap:22px}
.security-editorial__intro{grid-column:1;grid-row:1}
.security-editorial__rows{grid-column:2;grid-row:1 / span 2}
.security-editorial__more{grid-column:1;grid-row:2;align-self:end;justify-self:start;display:inline-flex;align-items:center;gap:10px;padding:10px 13px;border:1px solid var(--border-strong);border-radius:8px;background:var(--panel-cool);color:var(--accent)!important;font-size:14px;font-weight:600;line-height:1.35;text-decoration:none}
.security-editorial__more:hover{background:var(--panel-hover)}
.security-editorial__more:focus-visible{outline:2px solid var(--accent);outline-offset:4px}
@media(max-width:650px){
  .security-editorial__intro,.security-editorial__rows,.security-editorial__more{grid-column:auto;grid-row:auto}
}
`

const integrationFlowStyles = `
.integration-workflow__wires path.flow-base,
.vertical-diagram svg path.flow-base{stroke:var(--border)!important;stroke-width:1.5;vector-effect:non-scaling-stroke;fill:none}
.integration-workflow__wires path.flow-base--custom,
.vertical-diagram svg path.flow-base--custom{stroke:var(--border-strong)!important;stroke-dasharray:4 5;opacity:.7;animation:myco-dash-flow 4.5s linear infinite}
.integration-workflow__wires path.flow-glow,
.vertical-diagram svg path.flow-glow{stroke:var(--accent)!important;stroke-width:4;stroke-linecap:round;fill:none;opacity:0;vector-effect:non-scaling-stroke;stroke-dasharray:22 100;animation:myco-pulse-flow 3.2s cubic-bezier(.4,0,.2,1) infinite}
.integration-workflow__wires path.flow-core,
.vertical-diagram svg path.flow-core{stroke:var(--accent-dark)!important;stroke-width:1.75;stroke-linecap:round;fill:none;opacity:0;vector-effect:non-scaling-stroke;stroke-dasharray:12 100;animation:myco-pulse-flow 3.2s cubic-bezier(.4,0,.2,1) infinite}
.integration-workflow__wires path.flow-glow--custom,
.vertical-diagram svg path.flow-glow--custom{stroke:var(--accent)!important;stroke-width:3;opacity:0;stroke-dasharray:16 100;animation-duration:4.8s}
.integration-workflow__wires path.flow-core--custom,
.vertical-diagram svg path.flow-core--custom{stroke:var(--accent-dark)!important;stroke-width:1.35;opacity:0;stroke-dasharray:8 100;animation-duration:4.8s}
.stream--repo{animation-delay:0s!important}
.stream--github{animation-delay:.75s!important}
.stream--jira{animation-delay:1.05s!important}
.stream--slack{animation-delay:1.35s!important}
.stream--custom{animation-delay:1.65s!important}
.integration-workflow__logo{border-radius:16px;transition:box-shadow .3s ease;animation:myco-hub-pulse 3.2s ease-in-out infinite}
.diagram-engine img{transition:box-shadow .3s ease;animation:myco-hub-pulse 3.2s ease-in-out infinite}
.integration-workflow__tool{border-radius:10px;transition:border-color .3s ease,box-shadow .3s ease;animation:myco-node-arrive 3.2s ease-in-out infinite}
.integration-workflow__tool:nth-child(1),.diagram-grid .diagram-card:nth-child(1){animation-delay:1.15s}
.integration-workflow__tool:nth-child(2),.diagram-grid .diagram-card:nth-child(2){animation-delay:1.45s}
.integration-workflow__tool:nth-child(3),.diagram-grid .diagram-card:nth-child(3){animation-delay:1.75s}
.integration-workflow__tool:nth-child(4),.diagram-grid .diagram-card:nth-child(4){animation-delay:2.2s;animation-duration:4.8s}
.diagram-grid .diagram-card{animation:myco-node-arrive 3.2s ease-in-out infinite}
@keyframes myco-pulse-flow{
  0%{stroke-dashoffset:24;opacity:0}
  12%{opacity:.95}
  78%{opacity:.9}
  96%{stroke-dashoffset:-100;opacity:0}
  100%{stroke-dashoffset:-100;opacity:0}
}
@keyframes myco-dash-flow{
  from{stroke-dashoffset:18}
  to{stroke-dashoffset:0}
}
@keyframes myco-hub-pulse{
  0%,100%{box-shadow:0 0 0 0 rgba(155,207,255,0)}
  35%,55%{box-shadow:0 0 22px 0 rgba(155,207,255,.16)}
}
@keyframes myco-node-arrive{
  0%,25%,100%{box-shadow:0 0 0 0 rgba(155,207,255,0)}
  45%,60%{box-shadow:0 0 16px 0 rgba(155,207,255,.14)}
}
@media(prefers-reduced-motion:reduce){
  .integration-workflow__wires path,
  .vertical-diagram svg path,
  .integration-workflow__logo,
  .diagram-engine,
  .integration-workflow__tool,
  .diagram-grid .diagram-card{animation:none!important}
  .integration-workflow__wires path.flow-glow,
  .integration-workflow__wires path.flow-core,
  .vertical-diagram svg path.flow-glow,
  .vertical-diagram svg path.flow-core{display:none!important}
}
`

const frameReset = 'html,body{margin:0;overflow:hidden}#root{min-height:0}.live-measure{display:flow-root;min-height:0!important}.live-spacer{display:none!important}'

function LiveSection({kind}: {kind:'integration'|'security'}) {
  const section = liveSections[kind]
  const {theme} = useTheme()
  const iframe = useRef<HTMLIFrameElement>(null)
  const observer = useRef<ResizeObserver|null>(null)
  const [height,setHeight] = useState(kind === 'integration' ? 680 : 620)

  useEffect(() => {
    const doc = iframe.current?.contentDocument
    if (!doc?.documentElement) return
    doc.documentElement.setAttribute('data-theme', theme)
    doc.documentElement.style.colorScheme = theme
  }, [theme])

  function setupIntegrationWires(doc: Document, wrap: Element) {
    const svgNs = 'http://www.w3.org/2000/svg'
    const desktopSvg = wrap.querySelector('.integration-workflow__wires')
    if (desktopSvg && !desktopSvg.hasAttribute('data-animated-wires')) {
      desktopSvg.setAttribute('data-animated-wires', 'true')
      const streams = [
        { d: 'M120 140H410', cls: 'stream--repo', custom: false },
        { d: 'M500 140H550C584 140 578 35 600 35H625', cls: 'stream--github', custom: false },
        { d: 'M500 140H550C584 140 578 105 600 105H625', cls: 'stream--jira', custom: false },
        { d: 'M500 140H550C584 140 578 175 600 175H625', cls: 'stream--slack', custom: false },
        { d: 'M500 140H550C584 140 578 245 600 245H625', cls: 'stream--custom', custom: true },
      ]
      const g = doc.createElementNS(svgNs, 'g')
      g.setAttribute('fill', 'none')
      for (const s of streams) {
        const base = doc.createElementNS(svgNs, 'path')
        base.setAttribute('d', s.d)
        base.setAttribute('class', s.custom ? 'flow-base flow-base--custom' : 'flow-base')
        g.appendChild(base)

        const glow = doc.createElementNS(svgNs, 'path')
        glow.setAttribute('d', s.d)
        glow.setAttribute('pathLength', '100')
        glow.setAttribute('class', `flow-glow ${s.cls}${s.custom ? ' flow-glow--custom' : ''}`)
        g.appendChild(glow)

        const core = doc.createElementNS(svgNs, 'path')
        core.setAttribute('d', s.d)
        core.setAttribute('pathLength', '100')
        core.setAttribute('class', `flow-core ${s.cls}${s.custom ? ' flow-core--custom' : ''}`)
        g.appendChild(core)
      }
      desktopSvg.replaceChildren(g)
    }

    const mobileSvg = wrap.querySelector('.vertical-diagram > svg')
    if (mobileSvg && !mobileSvg.hasAttribute('data-animated-wires')) {
      mobileSvg.setAttribute('data-animated-wires', 'true')
      const mobileClasses = ['stream--repo', 'stream--github', 'stream--jira', 'stream--slack', 'stream--custom']
      const origPaths = [...mobileSvg.querySelectorAll(':scope > path')]
      const nodes: SVGPathElement[] = []
      for (let i = 0; i < origPaths.length; i++) {
        const isCustom = i === origPaths.length - 1
        const cls = mobileClasses[i] || 'stream--custom'
        const d = origPaths[i].getAttribute('d') || ''

        const base = doc.createElementNS(svgNs, 'path')
        base.setAttribute('d', d)
        base.setAttribute('data-link-index', String(i))
        base.setAttribute('class', isCustom ? 'flow-base flow-base--custom' : 'flow-base')
        nodes.push(base)

        const glow = doc.createElementNS(svgNs, 'path')
        glow.setAttribute('d', d)
        glow.setAttribute('pathLength', '100')
        glow.setAttribute('data-link-index', String(i))
        glow.setAttribute('class', `flow-glow ${cls}${isCustom ? ' flow-glow--custom' : ''}`)
        nodes.push(glow)

        const core = doc.createElementNS(svgNs, 'path')
        core.setAttribute('d', d)
        core.setAttribute('pathLength', '100')
        core.setAttribute('data-link-index', String(i))
        core.setAttribute('class', `flow-core ${cls}${isCustom ? ' flow-core--custom' : ''}`)
        nodes.push(core)
      }
      mobileSvg.replaceChildren(...nodes)
    }
  }

  function observeHeight() {
    observer.current?.disconnect()
    const frame = iframe.current
    const doc = frame?.contentDocument
    const wrap = doc?.querySelector('.live-measure')
    if (!frame || !doc?.documentElement || !wrap) return
    const activeTheme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
    doc.documentElement.setAttribute('data-theme', activeTheme)
    doc.documentElement.style.colorScheme = activeTheme
    if (kind === 'integration') {
      setupIntegrationWires(doc, wrap)
    }
    function sync() {
      if (!wrap) return
      const diagram = wrap.querySelector('.vertical-diagram')
      if (diagram && diagram.getBoundingClientRect().width > 0) {
        const origin = diagram.getBoundingClientRect()
        const source = diagram.querySelector('.diagram-card')
        const engine = diagram.querySelector('.diagram-engine')
        if (source && engine) {
          const tools = [...diagram.querySelectorAll('.diagram-grid .diagram-card')]
          const edge = (node: Element, fromBottom: boolean) => {
            const bounds = node.getBoundingClientRect()
            return [bounds.left+bounds.width/2-origin.left,(fromBottom ? bounds.bottom : bounds.top)-origin.top]
          }
          const links = [[source,engine],...tools.map(tool => [engine,tool])]
          const row1Bottom = tools[1] ? tools[1].getBoundingClientRect().bottom - origin.top : 0
          for (const [index,[from,to]] of links.entries()) {
            const [x1,y1] = edge(from,true), [x2,y2] = edge(to,false)
            let d: string
            if (index >= 3 && row1Bottom > 0 && y2 > row1Bottom) {
              const trunkY = row1Bottom + (y2 - row1Bottom) * 0.45
              d = `M${x1} ${y1} L${x1} ${trunkY} C${x1} ${(trunkY + y2)/2} ${x2} ${trunkY} ${x2} ${y2}`
            } else {
              const cy = (y1+y2)/2
              d = `M${x1} ${y1} C${x1} ${cy} ${x2} ${cy} ${x2} ${y2}`
            }
            const matched = diagram.querySelectorAll(`svg > path[data-link-index="${index}"]`)
            if (matched.length > 0) {
              matched.forEach((p) => p.setAttribute('d', d))
            } else {
              diagram.querySelectorAll('svg > path')[index]?.setAttribute('d', d)
            }
          }
        }
      }
      setHeight(Math.ceil(wrap.getBoundingClientRect().height))
    }
    sync()
    observer.current = new ResizeObserver(sync)
    observer.current.observe(wrap)
  }

  useEffect(() => {
    const frame = iframe.current
    if (frame?.contentDocument?.readyState === 'complete' && frame.contentDocument.querySelector('.live-measure')) {
      observeHeight()
    }
    return () => {
      observer.current?.disconnect()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <section className="live-home-section" id={kind} aria-label={section.title}>
    <iframe ref={iframe} onLoad={observeHeight} title={section.title} style={{height}} srcDoc={`<!doctype html><html lang="en" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script>try{var p=window.parent&&window.parent.document&&window.parent.document.documentElement;var t=p&&p.getAttribute('data-theme');document.documentElement.setAttribute('data-theme',t==='dark'?'dark':'light');}catch(e){}</script><style>${liveStyles}\n${darkFrame}\n${kind === 'integration' ? integrationFlowStyles : ''}\n${frameReset}</style></head><body><div id="root"><div class="App live-measure"><div class="live-spacer"></div><div class="wrap" id="${section.id}">${section.markup}</div><div class="live-spacer"></div></div></div></body></html>`} />
  </section>
}

export function LiveWorkflowSection() { return <LiveSection kind="integration" /> }
export function LiveSecuritySection() { return <LiveSection kind="security" /> }
