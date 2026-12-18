"use client";

import Link from "next/link";
import { ArrowRight, BookOpen, GitPullRequest, KeyRound, Rocket, ShieldCheck, Wrench } from "lucide-react";
import { DocsVideoEmbed } from "./docs-components";
import { DOC_CATEGORIES } from "./docs-content";
import { DocsShell } from "./docs-shell";

export function DocsLanding() {
  return (
    <DocsShell>
      <div className="docs-landing">
        {/* Welcome hero */}
        <section className="docs-hero" aria-labelledby="docs-hero-title">
          <span className="docs-eyebrow">MYCO DEVELOPER DOCUMENTATION</span>
          <h1 id="docs-hero-title">Ship with evidence-backed PR reviews</h1>
          <p className="docs-lead">
            Go from zero to your first automated Myco pull request review. Configure your workspace,
            authorize GitHub repositories, connect your LLM key, and inspect line-level evidence.
          </p>
          <div className="docs-hero-actions">
            <Link href="/docs/getting-started/onboarding" className="docs-btn-primary">
              <Rocket size={16} aria-hidden="true" />
              <span>Start 9-step onboarding</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link href="/docs/getting-started/quickstart" className="docs-btn-secondary">
              <BookOpen size={16} aria-hidden="true" />
              <span>3-minute quickstart</span>
            </Link>
          </div>
        </section>

        {/* Featured quickstart / onboarding cards */}
        <section className="docs-landing-section" aria-label="Primary guides">
          <div className="docs-cards-grid docs-cards-grid--3">
            <Link href="/docs/getting-started/onboarding" className="docs-link-card">
              <span className="docs-card-icon"><Rocket size={18} aria-hidden="true" /></span>
              <div className="docs-link-card-head">
                <strong>First-Time Onboarding</strong>
                <span className="docs-badge">9 steps</span>
              </div>
              <p>Interactive checklist from workspace creation to inspecting your first PR review.</p>
              <span className="docs-link-card-cta">
                Begin setup <ArrowRight size={14} aria-hidden="true" />
              </span>
            </Link>

            <Link href="/docs/github/permissions-and-events" className="docs-link-card">
              <span className="docs-card-icon"><GitPullRequest size={18} aria-hidden="true" /></span>
              <div className="docs-link-card-head">
                <strong>GitHub App Integration</strong>
              </div>
              <p>Permissions, repository authorization, and the myco-review.yml workflow.</p>
              <span className="docs-link-card-cta">
                Configure GitHub <ArrowRight size={14} aria-hidden="true" />
              </span>
            </Link>

            <Link href="/docs/setup/api-keys-and-secrets" className="docs-link-card">
              <span className="docs-card-icon"><KeyRound size={18} aria-hidden="true" /></span>
              <div className="docs-link-card-head">
                <strong>API Keys & LLM Vault</strong>
              </div>
              <p>Connect OpenAI, Anthropic, Groq, or Grok keys via Vault or GitHub Secrets.</p>
              <span className="docs-link-card-cta">
                Set up credentials <ArrowRight size={14} aria-hidden="true" />
              </span>
            </Link>
          </div>
        </section>

        {/* Demo video section */}
        <section className="docs-landing-section" aria-labelledby="docs-demo-heading">
          <h2 id="docs-demo-heading" className="docs-h2">
            Product demonstration
          </h2>
          <DocsVideoEmbed
            title="Myco Product Walkthrough: Setup to First PR Review"
            description="See how Myco connects to your GitHub repository, authorizes runners via OIDC, and posts evidence-backed findings directly on pull requests."
            durationLabel="Demo Video"
            chapters={[
              { time: "00:00", title: "Workspace & GitHub App installation" },
              { time: "01:15", title: "Configuring LLM Vault credentials" },
              { time: "02:10", title: "Merging myco/setup-review-workflow" },
              { time: "03:00", title: "Inspecting PR findings & line evidence" },
            ]}
            keySteps={[
              "Create a workspace and authorize your GitHub installation.",
              "Add your LLM provider key in the Dashboard Vault or GitHub Secrets.",
              "Merge the setup PR and open a test pull request.",
              "Inspect the inline comment, exact line reference, and check status.",
            ]}
          />
        </section>

        {/* All documentation categories */}
        <section className="docs-landing-section" aria-labelledby="docs-categories-heading">
          <h2 id="docs-categories-heading" className="docs-h2">
            Browse documentation
          </h2>
          <div className="docs-cards-grid">
            {DOC_CATEGORIES.map((category) => (
              <Link
                key={category.id}
                href={`/docs/${category.items[0].slug}`}
                className="docs-link-card"
              >
                <div className="docs-link-card-head">
                  <strong>{category.title}</strong>
                  <span className="docs-badge">{category.items.length}</span>
                </div>
                <p>{category.description}</p>
                <span className="docs-link-card-cta">
                  Explore {category.title} <ArrowRight size={14} aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </section>

        {/* Troubleshooting & security shortcuts */}
        <section className="docs-landing-section" aria-label="Helpful shortcuts">
          <div className="docs-cards-grid">
            <Link href="/docs/troubleshooting/common-issues" className="docs-link-card">
              <span className="docs-card-icon"><Wrench size={18} aria-hidden="true" /></span>
              <div className="docs-link-card-head">
                <strong>Troubleshooting & FAQ</strong>
              </div>
              <p>Fix missing PR reviews, OIDC token errors, or seat entitlement blocks.</p>
              <span className="docs-link-card-cta">
                View troubleshooting <ArrowRight size={14} aria-hidden="true" />
              </span>
            </Link>

            <Link href="/docs/configuration/credentials-and-security" className="docs-link-card">
              <span className="docs-card-icon"><ShieldCheck size={18} aria-hidden="true" /></span>
              <div className="docs-link-card-head">
                <strong>Security & Read-Only Access</strong>
              </div>
              <p>Understand scoped repository permissions, OIDC/E-JWT grants, and Vault encryption.</p>
              <span className="docs-link-card-cta">
                Read security model <ArrowRight size={14} aria-hidden="true" />
              </span>
            </Link>
          </div>
        </section>
      </div>
    </DocsShell>
  );
}
