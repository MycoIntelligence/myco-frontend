"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Info,
  Lightbulb,
  Play,
  Terminal,
} from "lucide-react";
import type {
  DocBlock,
  DocCalloutVariant,
  DocStepItem,
  DocTabItem,
} from "./docs-types";

export function DocsCopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard errors in restricted environments
    }
  };

  return (
    <button
      type="button"
      className="docs-copy-btn"
      onClick={() => void handleCopy()}
      aria-label={copied ? "Copied to clipboard" : "Copy code to clipboard"}
    >
      {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      <span>{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

export function DocsCodeBlock({
  language,
  filename,
  code,
}: {
  language: string;
  filename?: string;
  code: string;
}) {
  return (
    <div className="docs-code-wrap">
      <div className="docs-code-bar">
        <span className="docs-code-meta">
          <Terminal size={13} aria-hidden="true" />
          <span>{filename || language}</span>
        </span>
        <DocsCopyButton text={code} />
      </div>
      <pre className="docs-code-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}

const CALLOUT_ICON: Record<DocCalloutVariant, typeof Info> = {
  info: Info,
  note: Info,
  tip: Lightbulb,
  warning: AlertTriangle,
};

export function DocsCallout({
  variant,
  title,
  text,
}: {
  variant: DocCalloutVariant;
  title: string;
  text: string;
}) {
  const Icon = CALLOUT_ICON[variant];
  return (
    <aside className={`docs-callout docs-callout--${variant}`} aria-label={title}>
      <span className="docs-callout-icon" aria-hidden="true">
        <Icon size={17} />
      </span>
      <div>
        <strong className="docs-callout-title">{title}</strong>
        <p className="docs-callout-text">{text}</p>
      </div>
    </aside>
  );
}

export function DocsTabs({ items }: { items: DocTabItem[] }) {
  const [activeIdx, setActiveIdx] = useState(0);
  const active = items[activeIdx] || items[0];

  return (
    <div className="docs-tabs">
      <div className="docs-tab-list" role="tablist">
        {items.map((item, idx) => (
          <button
            key={item.label}
            type="button"
            role="tab"
            aria-selected={idx === activeIdx}
            className={`docs-tab-btn${idx === activeIdx ? " is-active" : ""}`}
            onClick={() => setActiveIdx(idx)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {active && (
        <div className="docs-tab-panel" role="tabpanel">
          {active.description && <p className="docs-p">{active.description}</p>}
          {active.bullets && active.bullets.length > 0 && (
            <ul className="docs-list">
              {active.bullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          )}
          {active.code && (
            <DocsCodeBlock
              language={active.code.language}
              filename={active.code.filename}
              code={active.code.content}
            />
          )}
        </div>
      )}
    </div>
  );
}

export function DocsSteps({
  items,
  trackProgress = false,
}: {
  items: DocStepItem[];
  trackProgress?: boolean;
}) {
  const [completed, setCompleted] = useState<number[]>([]);

  const toggleStep = (idx: number) => {
    setCompleted((prev) =>
      prev.includes(idx) ? prev.filter((item) => item !== idx) : [...prev, idx]
    );
  };

  return (
    <div className="docs-steps-wrap">
      {trackProgress && (
        <div className="docs-progress-bar" aria-label="Onboarding progress">
          <div className="docs-progress-head">
            <span>
              Setup progress: {completed.length} of {items.length} steps completed
            </span>
            <span>{Math.round((completed.length / items.length) * 100)}%</span>
          </div>
          <div className="docs-progress-track">
            <div
              className="docs-progress-fill"
              style={{ width: `${(completed.length / items.length) * 100}%` }}
            />
          </div>
        </div>
      )}

      <ol className="docs-steps">
        {items.map((step, idx) => {
          const isDone = completed.includes(idx);
          return (
            <li key={step.title} className={`docs-step${isDone ? " is-done" : ""}`}>
              <div className="docs-step-marker">
                {trackProgress ? (
                  <button
                    type="button"
                    className={`docs-step-check${isDone ? " is-done" : ""}`}
                    aria-label={
                      isDone
                        ? `Mark step ${idx + 1} incomplete`
                        : `Mark step ${idx + 1} complete`
                    }
                    onClick={() => toggleStep(idx)}
                  >
                    {isDone ? <Check size={13} aria-hidden="true" /> : idx + 1}
                  </button>
                ) : (
                  <span className="docs-step-num">{idx + 1}</span>
                )}
              </div>
              <div className="docs-step-body">
                <h3 className="docs-step-title">{step.title}</h3>
                <p className="docs-p">{step.description}</p>
                {step.code && (
                  <DocsCodeBlock
                    language={step.code.language}
                    filename={step.code.filename}
                    code={step.code.content}
                  />
                )}
                {step.expectedResult && (
                  <div className="docs-step-meta">
                    <strong>Expected result:</strong> {step.expectedResult}
                  </div>
                )}
                {step.commonError && (
                  <div className="docs-step-meta docs-step-meta--warn">
                    <strong>Common error:</strong> {step.commonError}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function DocsVideoEmbed({
  title,
  description,
  durationLabel,
  chapters,
  keySteps,
}: {
  title: string;
  description: string;
  durationLabel?: string;
  chapters?: Array<{ time: string; title: string }>;
  keySteps?: string[];
}) {
  const videoUrl = (process.env.NEXT_PUBLIC_MYCO_DOCS_DEMO_VIDEO_URL || "").trim();
  const [playing, setPlaying] = useState(false);

  const isDirectMedia = /\.(mp4|webm|mov)(\?.*)?$/i.test(videoUrl);

  return (
    <section className="docs-video-card" aria-label={title}>
      <div className="docs-video-stage">
        {videoUrl && playing ? (
          isDirectMedia ? (
            <video
              className="docs-video-player"
              src={videoUrl}
              controls
              autoPlay
              playsInline
              poster="/opengraph-image.png"
            />
          ) : (
            <iframe
              className="docs-video-player"
              src={videoUrl}
              title={title}
              allow="autoplay; fullscreen; picture-in-picture"
              allowFullScreen
            />
          )
        ) : (
          <div className="docs-video-poster">
            <img
              src="/opengraph-image.png"
              alt="Myco product demonstration preview"
              className="docs-video-thumb"
            />
            <div className="docs-video-overlay">
              {videoUrl ? (
                <button
                  type="button"
                  className="docs-video-play-btn"
                  onClick={() => setPlaying(true)}
                  aria-label={`Play ${title}`}
                >
                  <Play size={22} aria-hidden="true" />
                  <span>Watch walkthrough</span>
                </button>
              ) : (
                <div className="docs-video-placeholder-badge">
                  <Play size={18} aria-hidden="true" />
                  <span>
                    Video source pending — set{" "}
                    <code>NEXT_PUBLIC_MYCO_DOCS_DEMO_VIDEO_URL</code> to enable playback
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="docs-video-info">
        <div className="docs-video-head">
          <h3>{title}</h3>
          {durationLabel && <span className="docs-badge">{durationLabel}</span>}
        </div>
        <p className="docs-p">{description}</p>

        {chapters && chapters.length > 0 && (
          <div className="docs-video-chapters">
            <span className="docs-video-sublabel">Chapters</span>
            <ul>
              {chapters.map((ch) => (
                <li key={ch.time}>
                  <code>{ch.time}</code>
                  <span>{ch.title}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {keySteps && keySteps.length > 0 && (
          <div className="docs-video-steps">
            <span className="docs-video-sublabel">Key steps covered</span>
            <ol>
              {keySteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  );
}

export function DocsBlockRenderer({
  block,
  trackStepProgress = false,
}: {
  block: DocBlock;
  trackStepProgress?: boolean;
}) {
  switch (block.type) {
    case "paragraph":
      return <p className="docs-p">{block.text}</p>;
    case "heading":
      return block.level === 2 ? (
        <h2 id={block.id} className="docs-h2">
          {block.text}
        </h2>
      ) : (
        <h3 id={block.id} className="docs-h3">
          {block.text}
        </h3>
      );
    case "callout":
      return <DocsCallout variant={block.variant} title={block.title} text={block.text} />;
    case "code":
      return (
        <DocsCodeBlock language={block.language} filename={block.filename} code={block.code} />
      );
    case "list":
      return block.ordered ? (
        <ol className="docs-list docs-list--ordered">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      ) : (
        <ul className="docs-list">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      );
    case "steps":
      return <DocsSteps items={block.items} trackProgress={trackStepProgress} />;
    case "tabs":
      return <DocsTabs items={block.items} />;
    case "table":
      return (
        <div className="docs-table-wrap">
          <table className="docs-table">
            <thead>
              <tr>
                {block.headers.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, idx) => (
                <tr key={idx}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "video":
      return (
        <DocsVideoEmbed
          title={block.title}
          description={block.description}
          durationLabel={block.durationLabel}
          chapters={block.chapters}
          keySteps={block.keySteps}
        />
      );
    case "screenshot":
      return (
        <figure className="docs-figure">
          <img src={block.src} alt={block.alt} className="docs-screenshot" />
          <figcaption className="docs-figcaption">{block.caption}</figcaption>
        </figure>
      );
    case "cards":
      return (
        <div className="docs-cards-grid">
          {block.items.map((card) => (
            <Link key={card.href + card.title} href={card.href} className="docs-link-card">
              <div className="docs-link-card-head">
                <strong>{card.title}</strong>
                {card.badge && <span className="docs-badge">{card.badge}</span>}
              </div>
              <p>{card.description}</p>
              <span className="docs-link-card-cta">
                Read guide <ArrowRight size={14} aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>
      );
  }
}
