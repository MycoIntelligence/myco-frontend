"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Code2,
  Cpu,
  FileText,
  FolderGit2,
  GitPullRequest,
  HelpCircle,
  Home,
  Layers,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Rocket,
  Search,
  Settings,
  Terminal,
  X,
} from "lucide-react";
import { AnimatedThemeToggler } from "../animated-theme-toggler";
import { DocsBlockRenderer } from "./docs-components";
import {
  DOC_CATEGORIES,
  extractToc,
  getDocNeighbors,
  searchDocs,
} from "./docs-content";
import type { DocPage } from "./docs-types";
import "./docs.css";

type DocsShellProps = {
  page?: DocPage;
  children?: React.ReactNode;
};

const CATEGORY_ICONS: Record<string, typeof BookOpen> = {
  "getting-started": Rocket,
  "installation-setup": FolderGit2,
  "github-integration": GitPullRequest,
  "core-features": Cpu,
  integrations: Plug,
  configuration: Settings,
  guides: BookOpen,
  troubleshooting: HelpCircle,
  reference: Code2,
};

export function DocsShell({ page, children }: DocsShellProps) {
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const cat of DOC_CATEGORIES) {
      const hasActive = page ? cat.items.some((i) => i.slug === page.slug) : cat.id === "getting-started";
      initial[cat.id] = hasActive || cat.id === "getting-started" || cat.id === "installation-setup";
    }
    return initial;
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedHitIdx, setSelectedHitIdx] = useState(0);
  const [activeHeading, setActiveHeading] = useState<string>("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  const toc = useMemo(() => (page ? extractToc(page) : []), [page]);
  const neighbors = useMemo(() => (page ? getDocNeighbors(page.slug) : {}), [page]);
  const searchHits = useMemo(() => searchDocs(searchQuery), [searchQuery]);

  // Global Cmd+K / Ctrl+K shortcut for search
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (event.key === "Escape") {
        setSearchOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (searchOpen) {
      setSelectedHitIdx(0);
      window.setTimeout(() => searchInputRef.current?.focus(), 20);
    }
  }, [searchOpen]);

  // Track active heading in right-side TOC
  useEffect(() => {
    if (toc.length === 0) return;
    setActiveHeading(toc[0].id);
    const elements = toc
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((e) => e.isIntersecting);
        if (visible?.target.id) {
          setActiveHeading(visible.target.id);
        }
      },
      { rootMargin: "-90px 0px -65% 0px", threshold: 0.1 }
    );
    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [toc]);

  useEffect(() => {
    if (!page) return;
    const activeCat = DOC_CATEGORIES.find((cat) => cat.items.some((i) => i.slug === page.slug));
    if (activeCat) {
      setOpenGroups((prev) => ({ ...prev, [activeCat.id]: true }));
    }
  }, [page]);

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const openSearchHit = (slug: string) => {
    setSearchOpen(false);
    setSearchQuery("");
    setMobileMenuOpen(false);
    router.push(`/docs/${slug}`);
  };

  return (
    <div className="docs-root">
      {/* Top sticky Mintlify-style documentation header */}
      <header className="docs-topbar">
        <div className="docs-topbar-inner">
          <div className="docs-topbar-left">
            <button
              type="button"
              className="docs-mobile-menu-btn"
              aria-label="Open documentation navigation"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu size={18} aria-hidden="true" />
            </button>

            <Link href="/docs" className="docs-brand">
              <img src="/marketing/myco-mark.png" alt="" width={24} height={26} />
              <span>Myco</span>
              <span className="docs-brand-pill">Docs</span>
            </Link>

            <nav className="docs-topnav" aria-label="Documentation sections">
              <Link
                href="/docs"
                className={!page ? "is-active" : undefined}
              >
                Overview
              </Link>
              <Link
                href="/docs/getting-started/onboarding"
                className={page?.slug === "getting-started/onboarding" ? "is-active" : undefined}
              >
                Onboarding
              </Link>
              <Link
                href="/docs/github/permissions-and-events"
                className={page?.slug.startsWith("github/") ? "is-active" : undefined}
              >
                GitHub Setup
              </Link>
              <Link
                href="/docs/reference/api-and-webhooks"
                className={page?.slug.startsWith("reference/") ? "is-active" : undefined}
              >
                API Reference
              </Link>
            </nav>
          </div>

          <div className="docs-topbar-right">
            <button
              type="button"
              className="docs-search-trigger"
              onClick={() => setSearchOpen(true)}
              aria-label="Search documentation"
            >
              <Search size={15} aria-hidden="true" />
              <span>Search docs...</span>
              <kbd>Cmd K</kbd>
            </button>
            <AnimatedThemeToggler />
            <Link href="/" className="docs-home-link">
              Website
            </Link>
          </div>
        </div>
      </header>

      {/* Main 3-column documentation layout */}
      <div className={`docs-frame${sidebarCollapsed ? " is-sidebar-collapsed" : ""}`}>
        {/* Desktop left sidebar */}
        <aside
          className={`docs-sidebar${sidebarCollapsed ? " is-collapsed" : ""}`}
          aria-label="Documentation sidebar"
        >
          {sidebarCollapsed ? (
            <div className="docs-sidebar-collapsed-rail">
              <button
                type="button"
                className="docs-sidebar-collapse-btn"
                onClick={() => setSidebarCollapsed(false)}
                aria-label="Expand sidebar"
                title="Expand sidebar"
              >
                <PanelLeftOpen size={16} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="docs-sidebar-card">
              <div className="docs-sidebar-card-head">
                <Link href="/docs" className="docs-sidebar-workspace">
                  <span className="docs-sidebar-workspace-mark">
                    <img src="/marketing/myco-mark.png" alt="" width={18} height={19} />
                  </span>
                  <span>Myco Docs</span>
                </Link>
                <button
                  type="button"
                  className="docs-sidebar-collapse-btn"
                  onClick={() => setSidebarCollapsed(true)}
                  aria-label="Collapse sidebar"
                  title="Collapse sidebar"
                >
                  <PanelLeftClose size={15} aria-hidden="true" />
                </button>
              </div>

              <nav className="docs-sidebar-nav" aria-label="Quick links">
                <Link
                  href="/docs"
                  className={`docs-sidebar-top-link${!page ? " is-active" : ""}`}
                >
                  <Home size={15} aria-hidden="true" />
                  <span>Overview</span>
                </Link>
                <Link
                  href="/docs/getting-started/onboarding"
                  className={`docs-sidebar-top-link${page?.slug === "getting-started/onboarding" ? " is-active" : ""}`}
                >
                  <Rocket size={15} aria-hidden="true" />
                  <span>9-Step Onboarding</span>
                </Link>
                <Link
                  href="/docs/github/permissions-and-events"
                  className={`docs-sidebar-top-link${page?.slug === "github/permissions-and-events" ? " is-active" : ""}`}
                >
                  <GitPullRequest size={15} aria-hidden="true" />
                  <span>GitHub App</span>
                </Link>
                <Link
                  href="/docs/reference/api-and-webhooks"
                  className={`docs-sidebar-top-link${page?.slug === "reference/api-and-webhooks" ? " is-active" : ""}`}
                >
                  <Terminal size={15} aria-hidden="true" />
                  <span>API Reference</span>
                </Link>

                <hr className="docs-sidebar-divider" />

                {DOC_CATEGORIES.map((category) => {
                  const CatIcon = CATEGORY_ICONS[category.id] || Layers;
                  const isExpanded = Boolean(openGroups[category.id]);
                  return (
                    <div key={category.id} className="docs-sidebar-group">
                      <button
                        type="button"
                        className="docs-sidebar-group-btn"
                        aria-expanded={isExpanded}
                        onClick={() => toggleGroup(category.id)}
                      >
                        <span className="docs-sidebar-group-label">
                          <CatIcon size={15} aria-hidden="true" />
                          <span>{category.title}</span>
                        </span>
                        {isExpanded ? (
                          <ChevronDown size={14} aria-hidden="true" />
                        ) : (
                          <ChevronRight size={14} aria-hidden="true" />
                        )}
                      </button>
                      {isExpanded && (
                        <ul className="docs-sidebar-sublist">
                          {category.items.map((item) => {
                            const isActive = page?.slug === item.slug;
                            return (
                              <li key={item.slug}>
                                <Link
                                  href={`/docs/${item.slug}`}
                                  className={`docs-sidebar-link${isActive ? " is-active" : ""}`}
                                  aria-current={isActive ? "page" : undefined}
                                >
                                  <FileText size={14} aria-hidden="true" />
                                  <span className="docs-sidebar-link-text">{item.title}</span>
                                  {item.badge && <span className="docs-badge">{item.badge}</span>}
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </nav>
            </div>
          )}
        </aside>

        {/* Center main reading column */}
        <main id="docs-main" className="docs-main">
          {page ? (
            <article className="docs-article">
              <nav className="docs-breadcrumbs" aria-label="Breadcrumb">
                <Link href="/docs">Docs</Link>
                <ChevronRight size={14} aria-hidden="true" />
                <span>{page.category}</span>
                <ChevronRight size={14} aria-hidden="true" />
                <span aria-current="page">{page.title}</span>
              </nav>

              <header className="docs-page-header">
                {page.eyebrow && <span className="docs-eyebrow">{page.eyebrow}</span>}
                <h1>{page.title}</h1>
                <p className="docs-lead">{page.description}</p>
                {page.readTime && (
                  <div className="docs-page-meta">
                    <BookOpen size={14} aria-hidden="true" />
                    <span>{page.readTime} read</span>
                  </div>
                )}
              </header>

              <div className="docs-prose">
                {page.blocks.map((block, idx) => (
                  <DocsBlockRenderer
                    key={`${page.slug}-${idx}`}
                    block={block}
                    trackStepProgress={page.slug === "getting-started/onboarding"}
                  />
                ))}
              </div>

              {(neighbors.prev || neighbors.next) && (
                <nav className="docs-pager" aria-label="Previous and next pages">
                  {neighbors.prev ? (
                    <Link href={`/docs/${neighbors.prev.slug}`} className="docs-pager-card">
                      <span className="docs-pager-dir">
                        <ArrowLeft size={14} aria-hidden="true" /> Previous
                      </span>
                      <strong>{neighbors.prev.title}</strong>
                    </Link>
                  ) : (
                    <span />
                  )}
                  {neighbors.next && (
                    <Link
                      href={`/docs/${neighbors.next.slug}`}
                      className="docs-pager-card docs-pager-card--next"
                    >
                      <span className="docs-pager-dir">
                        Next <ArrowRight size={14} aria-hidden="true" />
                      </span>
                      <strong>{neighbors.next.title}</strong>
                    </Link>
                  )}
                </nav>
              )}
            </article>
          ) : (
            children
          )}
        </main>

        {/* Right-side sticky Table of Contents */}
        {page && toc.length > 0 && (
          <aside className="docs-toc" aria-label="On this page">
            <div className="docs-toc-inner">
              <span className="docs-toc-title">On this page</span>
              <ul>
                {toc.map((item) => (
                  <li key={item.id} className={item.level === 3 ? "is-sub" : undefined}>
                    <a
                      href={`#${item.id}`}
                      className={activeHeading === item.id ? "is-active" : undefined}
                    >
                      {item.text}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        )}
      </div>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen && (
        <div
          className="docs-drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Documentation navigation"
        >
          <div className="docs-drawer">
            <div className="docs-drawer-head">
              <Link href="/docs" className="docs-brand" onClick={() => setMobileMenuOpen(false)}>
                <img src="/marketing/myco-mark.png" alt="" width={22} height={24} />
                <span>Myco Docs</span>
              </Link>
              <button
                type="button"
                className="docs-icon-close"
                aria-label="Close navigation"
                onClick={() => setMobileMenuOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <nav className="docs-sidebar-nav">
              {DOC_CATEGORIES.map((category) => {
                const CatIcon = CATEGORY_ICONS[category.id] || Layers;
                const isExpanded = Boolean(openGroups[category.id]);
                return (
                  <div key={category.id} className="docs-sidebar-group">
                    <button
                      type="button"
                      className="docs-sidebar-group-btn"
                      aria-expanded={isExpanded}
                      onClick={() => toggleGroup(category.id)}
                    >
                      <span className="docs-sidebar-group-label">
                        <CatIcon size={15} aria-hidden="true" />
                        <span>{category.title}</span>
                      </span>
                      {isExpanded ? (
                        <ChevronDown size={14} aria-hidden="true" />
                      ) : (
                        <ChevronRight size={14} aria-hidden="true" />
                      )}
                    </button>
                    {isExpanded && (
                      <ul className="docs-sidebar-sublist">
                        {category.items.map((item) => {
                          const isActive = page?.slug === item.slug;
                          return (
                            <li key={item.slug}>
                              <Link
                                href={`/docs/${item.slug}`}
                                className={`docs-sidebar-link${isActive ? " is-active" : ""}`}
                                onClick={() => setMobileMenuOpen(false)}
                              >
                                <FileText size={14} aria-hidden="true" />
                                <span className="docs-sidebar-link-text">{item.title}</span>
                                {item.badge && <span className="docs-badge">{item.badge}</span>}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Search modal */}
      {searchOpen && (
        <div
          className="docs-search-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Search documentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setSearchOpen(false);
          }}
        >
          <div className="docs-search-modal">
            <div className="docs-search-input-row">
              <Search size={17} aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                placeholder="Search onboarding, GitHub App, secrets, webhooks..."
                aria-label="Search documentation"
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSelectedHitIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSelectedHitIdx((i) => Math.min(i + 1, Math.max(0, searchHits.length - 1)));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSelectedHitIdx((i) => Math.max(i - 1, 0));
                  } else if (e.key === "Enter" && searchHits[selectedHitIdx]) {
                    e.preventDefault();
                    openSearchHit(searchHits[selectedHitIdx].slug);
                  }
                }}
              />
              <button
                type="button"
                className="docs-icon-close"
                aria-label="Close search"
                onClick={() => setSearchOpen(false)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="docs-search-results">
              {!searchQuery.trim() ? (
                <div className="docs-search-empty">
                  <p>Popular pages</p>
                  <div className="docs-search-quick">
                    <button
                      type="button"
                      onClick={() => openSearchHit("getting-started/onboarding")}
                    >
                      First-Time Onboarding Guide (9 steps)
                    </button>
                    <button
                      type="button"
                      onClick={() => openSearchHit("setup/api-keys-and-secrets")}
                    >
                      Configure API Keys & Secrets
                    </button>
                    <button
                      type="button"
                      onClick={() => openSearchHit("github/permissions-and-events")}
                    >
                      GitHub App Permissions & Events
                    </button>
                    <button
                      type="button"
                      onClick={() => openSearchHit("reference/api-and-webhooks")}
                    >
                      API & Webhooks Reference
                    </button>
                  </div>
                </div>
              ) : searchHits.length === 0 ? (
                <div className="docs-search-empty">
                  No documentation matched &ldquo;{searchQuery}&rdquo;. Try searching for{" "}
                  <code>myco-review.yml</code>, <code>OIDC</code>, or <code>Vault</code>.
                </div>
              ) : (
                <ul className="docs-search-list">
                  {searchHits.map((hit, idx) => (
                    <li key={hit.slug}>
                      <button
                        type="button"
                        className={`docs-search-hit${idx === selectedHitIdx ? " is-selected" : ""}`}
                        onClick={() => openSearchHit(hit.slug)}
                      >
                        <span className="docs-search-cat">{hit.category}</span>
                        <strong>{hit.title}</strong>
                        <span className="docs-search-snippet">{hit.snippet}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
