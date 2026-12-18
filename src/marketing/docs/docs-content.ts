import type { DocBlock, DocCategory, DocPage, DocSearchHit } from "./docs-types";

export const DOC_CATEGORIES: DocCategory[] = [
  {
    id: "getting-started",
    title: "Getting Started",
    description: "Core concepts, quickstart, 9-step onboarding, and system architecture.",
    items: [
      { slug: "getting-started/onboarding", title: "First-Time Onboarding Guide", badge: "Start here" },
      { slug: "getting-started/introduction", title: "Introduction to Myco" },
      { slug: "getting-started/quickstart", title: "Quickstart" },
      { slug: "getting-started/architecture", title: "Product Architecture" },
    ],
  },
  {
    id: "installation-setup",
    title: "Installation & Setup",
    description: "Workspaces, GitHub App authorization, LLM credentials, and environment variables.",
    items: [
      { slug: "setup/workspace-and-github", title: "Create Workspace & Connect GitHub" },
      { slug: "setup/github-app", title: "Install GitHub App & Authorize Repos" },
      { slug: "setup/api-keys-and-secrets", title: "Configure API Keys & Secrets" },
      { slug: "setup/environment-variables", title: "Runner & Control Plane Env Vars" },
    ],
  },
  {
    id: "github-integration",
    title: "GitHub Integration",
    description: "Permissions, PR events, automatic review lifecycle, and inline comments.",
    items: [
      { slug: "github/permissions-and-events", title: "Permissions & Webhook Events" },
      { slug: "github/workflow-and-lifecycle", title: "PR Workflow & Review Lifecycle" },
      { slug: "github/inline-comments", title: "Inline Review Comments & Checks" },
      { slug: "github/troubleshooting", title: "Troubleshooting GitHub Integration" },
    ],
  },
  {
    id: "core-features",
    title: "Core Features",
    description: "AI PR review, requirement validation, line evidence, and cross-repo regressions.",
    items: [
      { slug: "features/pr-review", title: "AI PR Review & Requirement Validation" },
      { slug: "features/evidence-and-lines", title: "Code-Level Evidence & Line References" },
      { slug: "features/cross-repo-regression", title: "Cross-Repo Regression Detection" },
    ],
  },
  {
    id: "integrations",
    title: "Integrations",
    description: "GitHub, Jira, Slack, and custom workflow integrations.",
    items: [
      { slug: "integrations/overview", title: "Integrations Overview" },
    ],
  },
  {
    id: "configuration",
    title: "Configuration",
    description: "Credentials, workspace permissions, security, and team seats.",
    items: [
      { slug: "configuration/credentials-and-security", title: "Credentials & Security Model" },
      { slug: "configuration/team-and-repos", title: "Team Seats & Repo Configuration" },
    ],
  },
  {
    id: "guides",
    title: "Guides & Tutorials",
    description: "Recorded walkthroughs, first PR review, and team rollout workflows.",
    items: [
      { slug: "guides/walkthrough", title: "Product Demo & First PR Walkthrough" },
      { slug: "guides/team-onboarding", title: "Team Onboarding & Workflows" },
    ],
  },
  {
    id: "troubleshooting",
    title: "Troubleshooting",
    description: "Installation issues, missing PR reviews, config errors, and FAQ.",
    items: [
      { slug: "troubleshooting/common-issues", title: "Common Issues & FAQ" },
    ],
  },
  {
    id: "reference",
    title: "Reference",
    description: "Control Plane API endpoints, GitHub webhooks, env vars, and changelog.",
    items: [
      { slug: "reference/api-and-webhooks", title: "API & Webhooks Reference" },
      { slug: "reference/env-vars", title: "Environment Variables Reference" },
      { slug: "reference/changelog", title: "Changelog" },
    ],
  },
];

const WORKFLOW_YAML = `name: Myco PR Review
on:
  pull_request:
    types: [opened, synchronize, reopened, labeled]
concurrency:
  group: myco-review-\${{ github.event.pull_request.number }}
  cancel-in-progress: true
permissions:
  id-token: write
  contents: read
  pull-requests: write
  checks: write
jobs:
  review:
    if: >-
      github.event.pull_request.head.repo.full_name == github.repository &&
      github.head_ref != 'myco/setup-review-workflow' &&
      (github.event.action != 'labeled' || github.event.label.name == 'myco-review')
    runs-on: ubuntu-latest
    steps:
      - name: Run Myco review
        uses: MycoIntelligence/myco-bundled-action@v2
        env:
          MYCO_CONTROL_PLANE_URL: \${{ secrets.MYCO_CONTROL_PLANE_URL || vars.MYCO_CONTROL_PLANE_URL || 'https://control.myco.intelligence' }}
          LLM_PROVIDER: \${{ vars.LLM_PROVIDER || '' }}
          LLM_MODEL: \${{ vars.LLM_MODEL || '' }}
        with:
          pr_link: \${{ github.event.pull_request.html_url }}
          api_key: \${{ secrets.MYCO_LLM_KEY || secrets.MYCO_LLM_API_KEY || secrets.LLM_API_KEY || secrets.API_KEY || secrets.OPENAI_API_KEY || secrets.ANTHROPIC_API_KEY || secrets.GROQ_API_KEY || secrets.LITELLM_API_KEY || secrets.GROK_API_KEY || secrets.XAI_API_KEY }}`;

export const DOC_PAGES: DocPage[] = [
  {
    slug: "getting-started/onboarding",
    category: "Getting Started",
    eyebrow: "FIRST-TIME ONBOARDING",
    title: "First-Time Onboarding Guide",
    description:
      "Go from zero to your first automated Myco PR review in nine verified steps: workspace creation, GitHub App authorization, LLM credentials, workflow setup, and inspecting evidence.",
    readTime: "7 min",
    blocks: [
      {
        type: "callout",
        variant: "info",
        title: "What you need before starting",
        text: "A work email or Google/GitHub login for your Myco workspace, GitHub organization or repository admin access to install the Myco GitHub App, and an API key from your chosen LLM provider (OpenAI, Anthropic, Groq, or Grok/xAI).",
      },
      {
        type: "heading",
        id: "setup-overview",
        level: 2,
        text: "Complete 9-step setup overview",
      },
      {
        type: "paragraph",
        text: "Check off each step below as your team completes it. Your progress stays interactive while you follow the guide on this page.",
      },
      {
        type: "steps",
        items: [
          {
            title: "Create your Myco workspace",
            description:
              "Start a 14-day free trial or sign in at /signup (or /login) to provision your Myco dashboard workspace. Account sign-in supports email + password, 6-digit email OTP, Google Sign-In, and GitHub Sign-In.",
            expectedResult:
              "Your account is redirected to the Myco dashboard with an active workspace session cookie.",
            commonError:
              "If you see a workspace onboarding prompt after payment or sign-in, complete the workspace registration step before installing the GitHub App.",
          },
          {
            title: "Connect your GitHub account",
            description:
              "Inside the Myco dashboard, authorize your GitHub user identity via the GitHub OAuth callback (/api/v1/portal/github/callback). This proves ownership before linking a repository installation to your customer workspace.",
            expectedResult:
              "Your GitHub username appears connected in the dashboard portal status.",
            commonError:
              "Authorization fails if popups are blocked or if the OAuth state expires. Restart the GitHub connection flow from the dashboard.",
          },
          {
            title: "Install and authorize the Myco GitHub App",
            description:
              "Click Install GitHub App in the dashboard (which opens /github/install -> GitHub's installation screen). Choose your personal account or GitHub organization.",
            expectedResult:
              "GitHub redirects back to the dashboard and the installation status endpoint reports the new installation_id.",
            commonError:
              "Organization installations require an Organization Owner to approve the requested permissions (contents: read, pull_requests: write, issues: write, checks: write, metadata: read).",
          },
          {
            title: "Select repositories",
            description:
              "Select either specific repositories or all repositories under the installation. Myco only accesses repositories you explicitly authorize in GitHub and approve inside your workspace.",
            expectedResult:
              "Authorized repositories appear in your Myco dashboard repository list with pending or ready setup status.",
            commonError:
              "If a repository is missing, check GitHub App -> Configure -> Repository access and ensure the repo is included.",
          },
          {
            title: "Configure required API keys and credentials",
            description:
              "Myco uses Bring Your Own Key (BYOK) so LLM usage is billed directly by your model provider. Either store your encrypted key in the Dashboard LLM Vault (envelope-encrypted via MYCO_LLM_VAULT_MASTER_KEY) or add a repository secret such as MYCO_LLM_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, or GROQ_API_KEY in GitHub.",
            code: {
              language: "text",
              filename: "Supported GitHub Secret names (in resolution order)",
              content:
                "MYCO_LLM_KEY\nMYCO_LLM_API_KEY\nLLM_API_KEY\nOPENAI_API_KEY\nANTHROPIC_API_KEY\nGROQ_API_KEY\nLITELLM_API_KEY\nGROK_API_KEY\nXAI_API_KEY",
            },
            expectedResult:
              "Dashboard status shows LLM credentials configured, or your GitHub repository Secrets list contains your chosen provider key.",
            commonError:
              "A 401/403 from your LLM provider during review means the secret name is misspelled, empty, or lacks model permissions.",
          },
          {
            title: "Configure the PR workflow",
            description:
              "When you authorize a repository, Myco opens a setup pull request on branch myco/setup-review-workflow adding .github/workflows/myco-review.yml. Review and merge that setup PR (or add the workflow file manually).",
            code: {
              language: "yaml",
              filename: ".github/workflows/myco-review.yml",
              content: WORKFLOW_YAML,
            },
            expectedResult:
              ".github/workflows/myco-review.yml exists on your default branch and references MycoIntelligence/myco-bundled-action@v2.",
            commonError:
              "Workflow runs fail OIDC verification if permissions.id-token: write is missing from .github/workflows/myco-review.yml.",
          },
          {
            title: "Open a test pull request",
            description:
              "Create a feature branch, make a small code change, and open a pull request on the authorized repository (or add the myco-review label to an existing PR). Note that fork PRs are skipped by the workflow guard (head.repo.full_name == github.repository).",
            expectedResult:
              "GitHub sends a pull_request webhook to /api/v1/github/webhook and triggers the Myco PR Review workflow in GitHub Actions.",
            commonError:
              "If the workflow does not start, verify GitHub Actions is enabled for the repository and the PR is not from an external fork.",
          },
          {
            title: "Verify that Myco receives and processes the PR",
            description:
              "Open the Actions tab in your GitHub repository and watch the Run Myco review job. The runner requests an OIDC token, exchanges it with the Myco Control Plane (/api/v1/entitlements/authorize) for a short-lived E-JWT grant, and runs the review inside your GitHub Actions runner.",
            expectedResult:
              "The GitHub Actions job completes with status 0 and reports progress on the PR check run.",
            commonError:
              "If /api/v1/entitlements/authorize rejects the run, confirm the PR author has an assigned seat and the repository is approved in your dashboard.",
          },
          {
            title: "Understand review findings and evidence",
            description:
              "Return to your GitHub pull request to inspect the Myco check run, summary comment, and inline review comments. Every finding includes severity (e.g., P1/P2/P3), the exact file and line responsible, supporting evidence, and whether CI_GATE blocks merge.",
            expectedResult:
              "Actionable inline comments and a structured summary appear directly on the PR. Engineers decide what to fix and when to merge.",
            commonError:
              "If findings appear in the Actions summary but not inline on the PR, confirm pull-requests: write and checks: write are granted.",
          },
        ],
      },
      {
        type: "heading",
        id: "next-steps",
        level: 2,
        text: "Continue reading",
      },
      {
        type: "cards",
        items: [
          {
            title: "GitHub Permissions & Webhook Events",
            description: "Understand exact GitHub App permissions and PR triggers.",
            href: "/docs/github/permissions-and-events",
          },
          {
            title: "Troubleshooting GitHub Integration",
            description: "Resolve missing reviews, OIDC errors, and seat rejections.",
            href: "/docs/github/troubleshooting",
          },
        ],
      },
    ],
  },
  {
    slug: "getting-started/introduction",
    category: "Getting Started",
    eyebrow: "OVERVIEW",
    title: "Introduction to Myco",
    description:
      "Myco is software quality infrastructure that reviews GitHub pull requests against product requirements and traces potential downstream regressions before you merge.",
    readTime: "4 min",
    blocks: [
      {
        type: "heading",
        id: "what-myco-does",
        level: 2,
        text: "What Myco does",
      },
      {
        type: "paragraph",
        text: "Myco helps engineering teams verify that code changes behave as intended while they are still in pull request review. Rather than only checking syntax or style rules, Myco evaluates proposed diffs against available requirements, codebase context, and authorized repository dependencies.",
      },
      {
        type: "list",
        items: [
          "Reviews GitHub pull requests against product requirements, tickets, or PR intent.",
          "Points to the exact file and line responsible with concrete supporting evidence.",
          "Traces changes across authorized repositories to catch downstream regressions before merge.",
          "Keeps engineers in full control: Myco reads context and posts findings, while your team owns fixes and merge sign-off.",
        ],
      },
      {
        type: "heading",
        id: "how-myco-works",
        level: 2,
        text: "How Myco works",
      },
      {
        type: "paragraph",
        text: "Myco separates control-plane entitlement from customer-side execution. Your GitHub Actions runner executes MycoIntelligence/myco-bundled-action@v2 inside your own CI environment, authorizes via GitHub OIDC + a short-lived Entitlement JWT (E-JWT), and posts evidence-backed findings back to the pull request.",
      },
      {
        type: "cards",
        items: [
          {
            title: "9-Step Onboarding Guide",
            description: "Complete interactive setup from workspace creation to first PR review.",
            href: "/docs/getting-started/onboarding",
            badge: "Recommended",
          },
          {
            title: "Product Architecture",
            description: "Control Plane, OIDC/E-JWT grants, and customer-side runner boundary.",
            href: "/docs/getting-started/architecture",
          },
        ],
      },
    ],
  },
  {
    slug: "getting-started/quickstart",
    category: "Getting Started",
    eyebrow: "QUICKSTART",
    title: "Quickstart",
    description:
      "Get Myco running on a repository in minutes using the GitHub App and myco-review.yml.",
    readTime: "3 min",
    blocks: [
      {
        type: "paragraph",
        text: "If you already have an LLM API key and admin access to a GitHub repository, follow this condensed quickstart. For detailed error handling and verification, use the 9-step First-Time Onboarding Guide.",
      },
      {
        type: "steps",
        items: [
          {
            title: "Sign up and install the Myco GitHub App",
            description:
              "Create your workspace, connect GitHub, and authorize the target repository from the dashboard.",
          },
          {
            title: "Add your LLM API key",
            description:
              "Save your provider key in the Dashboard LLM Vault or add MYCO_LLM_KEY (or OPENAI_API_KEY / ANTHROPIC_API_KEY / GROQ_API_KEY) to GitHub repository Secrets.",
          },
          {
            title: "Merge the setup PR",
            description:
              "Merge the myco/setup-review-workflow PR opened by Myco (which adds .github/workflows/myco-review.yml), then open a pull request to trigger your first review.",
          },
        ],
      },
      {
        type: "code",
        language: "yaml",
        filename: ".github/workflows/myco-review.yml",
        code: WORKFLOW_YAML,
      },
    ],
  },
  {
    slug: "getting-started/architecture",
    category: "Getting Started",
    eyebrow: "ARCHITECTURE",
    title: "Product Architecture",
    description:
      "How the Myco Control Plane, GitHub App webhooks, OIDC authentication, and customer-side GitHub Actions runner interact.",
    readTime: "5 min",
    blocks: [
      {
        type: "heading",
        id: "execution-model",
        level: 2,
        text: "Customer-side execution & control plane separation",
      },
      {
        type: "paragraph",
        text: "Myco is architected so that code analysis runs inside your GitHub Actions runner (MycoIntelligence/myco-bundled-action@v2), while licensing, seat checks, and audit telemetry are managed by the Myco Control Plane.",
      },
      {
        type: "table",
        headers: ["Component", "Where it runs", "Responsibility"],
        rows: [
          [
            "Myco GitHub App",
            "GitHub -> /api/v1/github/webhook",
            "Receives HMAC-SHA256 signed installation and pull_request webhooks; opens setup PRs.",
          ],
          [
            "Control Plane & Dashboard",
            "Myco Backend (Node.js + SQLite / Supabase)",
            "Manages workspaces, seats, encrypted LLM Vault, OIDC verification, and E-JWT minting.",
          ],
          [
            "Customer Runner",
            "GitHub Actions (ubuntu-latest)",
            "Executes MycoIntelligence/myco-bundled-action@v2, checks out changed folders, and posts PR comments.",
          ],
        ],
      },
      {
        type: "heading",
        id: "security-boundaries",
        level: 2,
        text: "Security boundaries",
      },
      {
        type: "list",
        items: [
          "Source access is read-only (contents: read). Myco never pushes commits to your code branches.",
          "GitHub Actions authenticates to the Control Plane with short-lived OIDC tokens (audience: https://myco.intelligence).",
          "Entitlement grants (E-JWT) are signed with HMAC-SHA256 and expire in 600 seconds by default (EJWT_EXPIRY_SECONDS).",
          "Dashboard LLM Vault credentials are envelope-encrypted at rest and delivered over TLS only to authorized runner jobs.",
        ],
      },
    ],
  },
  {
    slug: "setup/workspace-and-github",
    category: "Installation & Setup",
    eyebrow: "STEP 1 & 2",
    title: "Create Workspace & Connect GitHub",
    description:
      "Create your Myco account, verify your session, and link your GitHub identity.",
    readTime: "3 min",
    blocks: [
      {
        type: "heading",
        id: "create-workspace",
        level: 2,
        text: "Create your workspace",
      },
      {
        type: "paragraph",
        text: "Visit /signup (or click Start Free Trial) to create your workspace. Myco supports password sign-up with 6-digit email OTP verification, Google Sign-In, and GitHub Sign-In.",
      },
      {
        type: "heading",
        id: "connect-github",
        level: 2,
        text: "Connect your GitHub account",
      },
      {
        type: "paragraph",
        text: "From the dashboard onboarding flow, connect your GitHub account via /api/v1/portal/github/callback. Myco verifies your GitHub user identity before allowing you to claim a GitHub App installation.",
      },
      {
        type: "callout",
        variant: "note",
        title: "Seat assignment",
        text: "Only developers whose pull requests Myco reviews require an admin-approved paid seat. Team members who only view findings do not consume a paid seat.",
      },
    ],
  },
  {
    slug: "setup/github-app",
    category: "Installation & Setup",
    eyebrow: "STEP 3 & 4",
    title: "Install GitHub App & Authorize Repos",
    description:
      "Install the Myco Code Reviewer GitHub App and select which repositories Myco can inspect.",
    readTime: "4 min",
    blocks: [
      {
        type: "heading",
        id: "install-app",
        level: 2,
        text: "Installing the GitHub App",
      },
      {
        type: "paragraph",
        text: "Trigger installation from the dashboard (which resolves the installation URL via /api/v1/github/install-url). Choose the target organization or personal account and select the repositories to authorize.",
      },
      {
        type: "heading",
        id: "setup-pr",
        level: 2,
        text: "Automatic setup pull request",
      },
      {
        type: "paragraph",
        text: "Once a repository is authorized, Myco creates branch myco/setup-review-workflow and opens a pull request adding .github/workflows/myco-review.yml. Merging this PR enables automated reviews on future pull requests.",
      },
      {
        type: "callout",
        variant: "tip",
        title: "Adding repositories later",
        text: "You can authorize additional repositories at any time in GitHub under Settings -> Integrations -> Applications -> MyCo Code Reviewer -> Configure.",
      },
    ],
  },
  {
    slug: "setup/api-keys-and-secrets",
    category: "Installation & Setup",
    eyebrow: "CREDENTIALS",
    title: "Configure API Keys & Secrets",
    description:
      "Provide your LLM API key via the encrypted Dashboard LLM Vault or GitHub Actions repository secrets.",
    readTime: "4 min",
    blocks: [
      {
        type: "paragraph",
        text: "Myco uses Bring Your Own Key (BYOK) for model inference. You can manage credentials centrally in the Dashboard LLM Vault or per-repository in GitHub Secrets.",
      },
      {
        type: "tabs",
        items: [
          {
            label: "Dashboard LLM Vault (Recommended)",
            description:
              "Store your provider API key once in the Myco Dashboard. Keys are envelope-encrypted at rest and fetched at runtime by authorized runners via /api/v1/runner/llm-credential.",
            bullets: [
              "Supports OpenAI, Anthropic, Groq, Grok/xAI, and OpenAI-compatible LiteLLM endpoints.",
              "No need to duplicate API keys across every GitHub repository.",
              "Rotate or revoke keys centrally from the dashboard.",
            ],
          },
          {
            label: "GitHub Repository Secrets",
            description:
              "Add one of the supported secret names under GitHub Repository -> Settings -> Secrets and variables -> Actions:",
            code: {
              language: "text",
              filename: "GitHub Actions Secret Names",
              content:
                "MYCO_LLM_KEY=sk-your-key-placeholder\n# Alternative supported names:\n# MYCO_LLM_API_KEY, LLM_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, GROQ_API_KEY, GROK_API_KEY",
            },
          },
        ],
      },
      {
        type: "callout",
        variant: "warning",
        title: "Never commit real API keys",
        text: "Always store API keys in GitHub Secrets or the Dashboard LLM Vault. Never hardcode real credentials in .github/workflows/myco-review.yml or repository source files.",
      },
    ],
  },
  {
    slug: "setup/environment-variables",
    category: "Installation & Setup",
    eyebrow: "CONFIGURATION",
    title: "Runner & Control Plane Env Vars",
    description:
      "Optional GitHub Actions variables and runner flags that control model selection, CI gating, and ticket behavior.",
    readTime: "4 min",
    blocks: [
      {
        type: "paragraph",
        text: "In addition to secrets, you can configure optional repository variables in GitHub (Settings -> Secrets and variables -> Actions -> Variables) or workflow inputs:",
      },
      {
        type: "table",
        headers: ["Variable / Input", "Example / Default", "Purpose"],
        rows: [
          ["LLM_PROVIDER", "openai", "Selects model provider (openai, anthropic, groq, grok)."],
          ["LLM_MODEL", "gpt-5.5", "Overrides the default model for the selected provider."],
          ["MYCO_CONTROL_PLANE_URL", "https://control.myco.intelligence", "Control Plane origin for OIDC / E-JWT grants."],
          ["CI_GATE", "true", "Fails the check run when findings meet or exceed GATE_MIN_SEVERITY."],
          ["GATE_MIN_SEVERITY", "P1", "Minimum finding severity that blocks merge (e.g., P1)."],
          ["VALIDATE_FINDINGS", "true", "Runs secondary verification to reduce false-positive findings."],
        ],
      },
    ],
  },
  {
    slug: "github/permissions-and-events",
    category: "GitHub Integration",
    eyebrow: "GITHUB APP",
    title: "Permissions & Webhook Events",
    description:
      "Exact GitHub App permissions and webhook events declared in Myco's manifest and handled by /api/v1/github/webhook.",
    readTime: "4 min",
    blocks: [
      {
        type: "heading",
        id: "app-permissions",
        level: 2,
        text: "Required GitHub App permissions",
      },
      {
        type: "table",
        headers: ["Permission", "Level", "Why Myco needs it"],
        rows: [
          ["contents", "read", "Read repository files and PR diffs to analyze changes."],
          ["pull_requests", "write", "Post summary and inline review comments on pull requests."],
          ["issues", "write", "Create or update issue-level tracking when enabled."],
          ["checks", "write", "Publish pass/fail check run status for CI gating."],
          ["metadata", "read", "Read repository metadata and installation scope."],
        ],
      },
      {
        type: "heading",
        id: "webhook-events",
        level: 2,
        text: "Subscribed webhook events",
      },
      {
        type: "list",
        items: [
          "installation — Tracks app installation, suspension, and removal.",
          "installation_repositories — Tracks repositories added to or removed from the installation.",
          "pull_request — Evaluates entitlement on opened, synchronize, reopened, and labeled (myco-review) actions.",
        ],
      },
    ],
  },
  {
    slug: "github/workflow-and-lifecycle",
    category: "GitHub Integration",
    eyebrow: "WORKFLOW",
    title: "PR Workflow & Review Lifecycle",
    description:
      "How opened, synchronize, reopened, and labeled PR events trigger Myco reviews in GitHub Actions.",
    readTime: "4 min",
    blocks: [
      {
        type: "heading",
        id: "trigger-events",
        level: 2,
        text: "Supported PR events",
      },
      {
        type: "list",
        items: [
          "opened — Runs an initial review when a new pull request is opened.",
          "synchronize — Cancels any in-progress run for the same PR (via concurrency group myco-review-<number>) and reviews newly pushed commits.",
          "reopened — Re-evaluates the PR if closed and reopened.",
          "labeled — Triggers a manual review when the myco-review label is applied.",
        ],
      },
      {
        type: "heading",
        id: "review-lifecycle",
        level: 2,
        text: "Automatic review lifecycle",
      },
      {
        type: "steps",
        items: [
          {
            title: "Event arrives & workflow starts",
            description:
              "GitHub triggers .github/workflows/myco-review.yml for same-repo PRs (ignoring the setup branch myco/setup-review-workflow).",
          },
          {
            title: "OIDC & entitlement authorization",
            description:
              "The runner exchanges a GitHub Actions OIDC token with /api/v1/entitlements/authorize to receive an E-JWT grant.",
          },
          {
            title: "Diff & context analysis",
            description:
              "Myco analyzes changed files, available requirements, and authorized dependencies, then validates candidate findings.",
          },
          {
            title: "PR comments & check status",
            description:
              "Findings are posted on the PR and a GitHub Check Run reports pass/fail according to CI_GATE and GATE_MIN_SEVERITY.",
          },
        ],
      },
    ],
  },
  {
    slug: "github/inline-comments",
    category: "GitHub Integration",
    eyebrow: "OUTPUT",
    title: "Inline Review Comments & Checks",
    description:
      "What Myco posts on your pull request and how to interpret severity, evidence, and check gates.",
    readTime: "3 min",
    blocks: [
      {
        type: "paragraph",
        text: "Each Myco review produces a structured PR summary and inline comments anchored to the exact line responsible for a finding.",
      },
      {
        type: "list",
        items: [
          "Severity classification (e.g., P1 merge-blocking, P2/P3 advisory).",
          "Exact file path and line number responsible for the mismatch or regression.",
          "Requirement or downstream dependency evidence explaining what behavior is at risk.",
          "Check Run status controlled by CI_GATE (default true) and GATE_MIN_SEVERITY (default P1).",
        ],
      },
    ],
  },
  {
    slug: "github/troubleshooting",
    category: "GitHub Integration",
    eyebrow: "DIAGNOSTICS",
    title: "Troubleshooting GitHub Integration",
    description:
      "Diagnose OIDC failures, missing reviews, sparse-checkout issues, and seat entitlement rejections.",
    readTime: "4 min",
    blocks: [
      {
        type: "table",
        headers: ["Symptom", "Likely cause", "Resolution"],
        rows: [
          [
            "Workflow fails before review starts",
            "Missing id-token: write permission in workflow YAML.",
            "Ensure permissions includes id-token: write, contents: read, pull-requests: write, checks: write.",
          ],
          [
            "Entitlement denied / no seat",
            "PR author does not have an assigned seat or trial limit reached.",
            "Assign a seat to the PR author in the Myco dashboard.",
          ],
          [
            "No workflow run on PR",
            "Setup PR on myco/setup-review-workflow was not merged, or PR is from an external fork.",
            "Merge the setup PR and test with a branch inside the same repository.",
          ],
          [
            "LLM provider 401/403",
            "Missing or invalid API key in Vault / GitHub Secrets.",
            "Verify the key in Dashboard LLM Vault or repository Secrets.",
          ],
        ],
      },
    ],
  },
  {
    slug: "features/pr-review",
    category: "Core Features",
    eyebrow: "CORE FEATURE",
    title: "AI PR Review & Requirement Validation",
    description:
      "Verify pull requests against product requirements, tickets, and agreed behavior before merging.",
    readTime: "4 min",
    blocks: [
      {
        type: "paragraph",
        text: "Myco checks pull requests against the requirements available to the review — whether from a PRD, ticket, or PR description — and flags mismatches before they reach production.",
      },
      {
        type: "callout",
        variant: "tip",
        title: "Illustrative example",
        text: "If checkout correctly charges $85 after a $15 discount on a $100 order, but the receipt still prints $100, Myco connects the discrepancy to the requirement that the receipt must match the charge and points to the exact line using the original subtotal.",
      },
      {
        type: "heading",
        id: "clarification-first",
        level: 2,
        text: "Clear assumptions before approval",
      },
      {
        type: "paragraph",
        text: "When an expectation is ambiguous or contradictory, Myco highlights what needs clarification so reviewers do not approve changes based on hidden assumptions.",
      },
    ],
  },
  {
    slug: "features/evidence-and-lines",
    category: "Core Features",
    eyebrow: "EVIDENCE",
    title: "Code-Level Evidence & Line References",
    description:
      "Every finding includes the exact file, line number, and verifiable reasoning.",
    readTime: "3 min",
    blocks: [
      {
        type: "paragraph",
        text: "Myco pairs each reported issue with exact line references and concrete evidence from the diff and surrounding context. When VALIDATE_FINDINGS is enabled, candidate findings go through a validation step to filter out speculative noise before posting to GitHub.",
      },
    ],
  },
  {
    slug: "features/cross-repo-regression",
    category: "Core Features",
    eyebrow: "INTELLIGENCE",
    title: "Cross-Repo Regression Detection",
    description:
      "Follow code changes across authorized repositories to spot downstream service regressions before merge.",
    readTime: "4 min",
    blocks: [
      {
        type: "paragraph",
        text: "A change can pass all local checks in the repository where it was written and still break a consumer service in another repository. Myco traces dependencies across repositories you have authorized and surfaces the affected consumer directly in the pull request review.",
      },
      {
        type: "list",
        items: [
          "Maps API, schema, and contract dependencies across authorized repositories.",
          "Identifies downstream consumers at risk before the breaking change is merged.",
          "Helps authors coordinate fixes with the owning service team in the same PR.",
        ],
      },
    ],
  },
  {
    slug: "integrations/overview",
    category: "Integrations",
    eyebrow: "ECOSYSTEM",
    title: "Integrations Overview",
    description:
      "Current live integrations (GitHub, GitHub Issues), configurable Jira tracking, and planned roadmap integrations.",
    readTime: "4 min",
    blocks: [
      {
        type: "table",
        headers: ["Integration", "Status", "Details"],
        rows: [
          [
            "GitHub",
            "Live",
            "Official GitHub App + Actions runner (MycoIntelligence/myco-bundled-action@v2) for inline PR reviews and check runs.",
          ],
          [
            "GitHub Issues",
            "Live (Optional)",
            "Set TICKET_PROVIDER=github-issues to create issues for merge-blocking findings.",
          ],
          [
            "Jira",
            "Configurable",
            "Supported via JIRA_BASE_URL, JIRA_EMAIL, JIRA_TOKEN, and JIRA_PROJECT when enabled; confirm availability for your workspace.",
          ],
          [
            "Slack & Custom Integrations",
            "Planned / Evaluation",
            "Team notifications and custom workflow hooks; confirm scope with the Myco team.",
          ],
        ],
      },
    ],
  },
  {
    slug: "configuration/credentials-and-security",
    category: "Configuration",
    eyebrow: "SECURITY",
    title: "Credentials & Security Model",
    description:
      "How Myco protects API keys, scopes repository access, and handles source code.",
    readTime: "4 min",
    blocks: [
      {
        type: "list",
        items: [
          "Scoped repository access: Myco only reads repositories you explicitly authorize in the GitHub App.",
          "Read-only source access: contents: read only — Myco never writes source code or pushes commits.",
          "Envelope encryption: Dashboard LLM Vault secrets are encrypted at rest with a 256-bit master key (MYCO_LLM_VAULT_MASTER_KEY).",
          "Short-lived grants: Runner authorization uses GitHub OIDC and short-lived E-JWT tokens.",
        ],
      },
      {
        type: "callout",
        variant: "note",
        title: "Compliance & data retention terms",
        text: "Specific retention periods, model routing, and compliance documentation are confirmed per workspace with the Myco team. Visit /security/ or /privacy/ for the current public policy.",
      },
    ],
  },
  {
    slug: "configuration/team-and-repos",
    category: "Configuration",
    eyebrow: "ADMINISTRATION",
    title: "Team Seats & Repo Configuration",
    description:
      "Manage developer seats, repository approvals, and trial vs Team/Enterprise plans.",
    readTime: "3 min",
    blocks: [
      {
        type: "paragraph",
        text: "Paid seats are admin-approved and required only for developers whose pull requests Myco reviews. Reviewers or stakeholders who only read findings do not require a paid seat.",
      },
      {
        type: "list",
        items: [
          "Team plan: $20 per reviewed developer / month, or $16 per developer / month billed annually ($192/year).",
          "Free trial: 14-day trial available without a credit card; LLM provider usage is billed separately by your model provider.",
          "Enterprise plan: Custom deployment, repository scope, and commercial terms.",
        ],
      },
    ],
  },
  {
    slug: "guides/walkthrough",
    category: "Guides & Tutorials",
    eyebrow: "WALKTHROUGH",
    title: "Product Demo & First PR Walkthrough",
    description:
      "Watch the Myco demonstration video and follow the end-to-end walkthrough of your first pull request review.",
    readTime: "5 min",
    blocks: [
      {
        type: "video",
        title: "Myco Product Walkthrough: Setup to First PR Review",
        description:
          "End-to-end walkthrough showing workspace creation, GitHub App authorization, workflow setup, and inspecting evidence-backed findings on a pull request.",
        durationLabel: "Walkthrough",
        chapters: [
          { time: "00:00", title: "Workspace & GitHub App installation" },
          { time: "01:15", title: "Configuring LLM Vault credentials" },
          { time: "02:10", title: "Merging myco/setup-review-workflow" },
          { time: "03:00", title: "Inspecting PR findings & line evidence" },
        ],
        keySteps: [
          "Create a workspace and authorize your GitHub installation.",
          "Add your LLM provider key in the Dashboard Vault or GitHub Secrets.",
          "Merge the setup PR and open a test pull request.",
          "Inspect the inline comment, exact line reference, and check status.",
        ],
      },
      {
        type: "heading",
        id: "first-pr-checklist",
        level: 2,
        text: "First PR checklist",
      },
      {
        type: "list",
        ordered: true,
        items: [
          "Confirm .github/workflows/myco-review.yml is merged on the default branch.",
          "Open a pull request from a branch in the same repository (not a fork).",
          "Wait for the Run Myco review GitHub Actions job to complete.",
          "Review the inline findings and summary comment on the pull request.",
        ],
      },
    ],
  },
  {
    slug: "guides/team-onboarding",
    category: "Guides & Tutorials",
    eyebrow: "TEAM ROLLOUT",
    title: "Team Onboarding & Workflows",
    description:
      "Best practices for rolling out Myco across an engineering team.",
    readTime: "3 min",
    blocks: [
      {
        type: "list",
        ordered: true,
        items: [
          "Start with one high-impact repository (such as checkout, billing, or core API).",
          "Run Myco in advisory mode (CI_GATE=false) for the first few PRs if your team wants to calibrate severity thresholds.",
          "Assign seats to active PR authors in the dashboard and enable CI_GATE=true with GATE_MIN_SEVERITY=P1 once ready.",
          "Authorize dependent repositories so Myco can trace cross-repository changes.",
        ],
      },
    ],
  },
  {
    slug: "troubleshooting/common-issues",
    category: "Troubleshooting",
    eyebrow: "TROUBLESHOOTING",
    title: "Common Issues & FAQ",
    description:
      "Quick answers for installation problems, authorization errors, missing reviews, and configuration mistakes.",
    readTime: "4 min",
    blocks: [
      {
        type: "heading",
        id: "missing-reviews",
        level: 2,
        text: "Why did Myco not review my pull request?",
      },
      {
        type: "list",
        items: [
          "The setup PR on myco/setup-review-workflow has not been merged yet.",
          "The pull request was opened from an external fork (skipped by head.repo.full_name == github.repository).",
          "The PR author does not have an active seat assigned in the Myco dashboard.",
          "GitHub Actions is disabled or blocked by branch protection rules.",
        ],
      },
      {
        type: "heading",
        id: "faq",
        level: 2,
        text: "Frequently asked questions",
      },
      {
        type: "table",
        headers: ["Question", "Answer"],
        rows: [
          [
            "Does Myco modify my code or merge PRs?",
            "No. Myco has contents: read access only and never pushes commits or merges pull requests.",
          ],
          [
            "Who pays for LLM token usage?",
            "You bring your own LLM API key, so token usage is billed directly by your model provider.",
          ],
          [
            "Which languages are supported?",
            "Myco supports all programming languages; confirm repository setup for your stack.",
          ],
        ],
      },
    ],
  },
  {
    slug: "reference/api-and-webhooks",
    category: "Reference",
    eyebrow: "REFERENCE",
    title: "API & Webhooks Reference",
    description:
      "Verified Control Plane API routes and GitHub webhook endpoints.",
    readTime: "4 min",
    blocks: [
      {
        type: "heading",
        id: "control-plane-endpoints",
        level: 2,
        text: "Control Plane & GitHub endpoints",
      },
      {
        type: "table",
        headers: ["Method & Path", "Purpose"],
        rows: [
          ["POST /api/v1/github/webhook", "Receives HMAC-SHA256 signed GitHub App webhooks (X-Hub-Signature-256)."],
          ["GET /api/v1/github/install-url", "Returns the GitHub App installation URL for the workspace."],
          ["GET /api/v1/github/installation-status", "Reports whether the GitHub App installation is active."],
          ["POST /api/v1/entitlements/authorize", "Verifies GitHub OIDC token and issues a short-lived E-JWT grant."],
          ["POST /api/v1/entitlements/verify-grant", "Validates an E-JWT entitlement grant."],
          ["POST /api/v1/runner/llm-credential", "Delivers vault-stored LLM credentials to an authorized runner."],
          ["POST /api/ingest-metrics", "Ingests review execution telemetry from the runner."],
          ["GET /api/health", "Service health check endpoint."],
        ],
      },
      {
        type: "heading",
        id: "marketing-endpoints",
        level: 2,
        text: "Website assistant endpoint",
      },
      {
        type: "code",
        language: "bash",
        filename: "POST /api/chat/ask",
        code: `curl -X POST https://www.mycointelligence.com/api/chat/ask \\
  -H "Content-Type: application/json" \\
  -d '{"question": "How does Myco review pull requests?"}'`,
      },
    ],
  },
  {
    slug: "reference/env-vars",
    category: "Reference",
    eyebrow: "REFERENCE",
    title: "Environment Variables Reference",
    description:
      "Verified environment variables used across the Myco Control Plane, Customer Runner, and Docs portal.",
    readTime: "4 min",
    blocks: [
      {
        type: "table",
        headers: ["Variable", "Scope", "Description"],
        rows: [
          ["MYCO_CONTROL_PLANE_URL", "Runner / CI", "Origin URL of the Myco Control Plane."],
          ["MYCO_LLM_API_KEY / MYCO_LLM_KEY", "Runner Secret", "Primary customer LLM API key secret."],
          ["OPENAI_API_KEY / ANTHROPIC_API_KEY / GROQ_API_KEY", "Runner Secret", "Provider-specific LLM API key alternatives."],
          ["LLM_PROVIDER / LLM_MODEL", "Runner Var", "Optional provider and model override."],
          ["CI_GATE / GATE_MIN_SEVERITY", "Runner Var", "Controls merge-blocking check status (default true / P1)."],
          ["MYCO_LLM_VAULT_MASTER_KEY", "Control Plane", "256-bit key used to envelope-encrypt Dashboard Vault keys."],
          ["GITHUB_APP_WEBHOOK_SECRET", "Control Plane", "HMAC-SHA256 secret verifying GitHub App webhook deliveries."],
          ["NEXT_PUBLIC_MYCO_DOCS_DEMO_VIDEO_URL", "Frontend Docs", "Configurable URL for the documentation walkthrough demo video."],
        ],
      },
    ],
  },
  {
    slug: "reference/changelog",
    category: "Reference",
    eyebrow: "CHANGELOG",
    title: "Changelog",
    description:
      "Recent platform updates across Myco PR Review, GitHub App onboarding, and the developer portal.",
    readTime: "2 min",
    blocks: [
      {
        type: "list",
        items: [
          "Dedicated Developer Documentation & 9-Step Onboarding Portal (/docs) with full-text search, interactive step progress, copyable workflows, and configurable demo video embed.",
          "MycoIntelligence/myco-bundled-action@v2 standardized across repository setup PRs with OIDC + E-JWT entitlement grants.",
          "Durable GitHub App setup queue and Dashboard LLM Vault envelope encryption.",
          "Light & Dark Mode design system across marketing, authentication, and documentation.",
        ],
      },
    ],
  },
];

export function getDocPage(slug: string): DocPage | undefined {
  const normalized = slug.replace(/^\/+|\/+$/g, "");
  return DOC_PAGES.find((page) => page.slug === normalized);
}

export function getDocNeighbors(slug: string): { prev?: DocPage; next?: DocPage } {
  const idx = DOC_PAGES.findIndex((p) => p.slug === slug);
  if (idx < 0) return {};
  return {
    prev: idx > 0 ? DOC_PAGES[idx - 1] : undefined,
    next: idx < DOC_PAGES.length - 1 ? DOC_PAGES[idx + 1] : undefined,
  };
}

export function extractToc(page: DocPage): Array<{ id: string; text: string; level: 2 | 3 }> {
  const items: Array<{ id: string; text: string; level: 2 | 3 }> = [];
  for (const block of page.blocks) {
    if (block.type === "heading") {
      items.push({ id: block.id, text: block.text, level: block.level });
    }
  }
  return items;
}

function blockToPlainText(block: DocBlock): string {
  switch (block.type) {
    case "paragraph":
    case "heading":
      return block.text;
    case "callout":
      return `${block.title} ${block.text}`;
    case "code":
      return `${block.filename || ""} ${block.code}`;
    case "list":
      return block.items.join(" ");
    case "steps":
      return block.items
        .map(
          (s) =>
            `${s.title} ${s.description} ${s.expectedResult || ""} ${s.commonError || ""} ${s.code?.content || ""}`
        )
        .join(" ");
    case "tabs":
      return block.items
        .map((t) => `${t.label} ${t.description || ""} ${(t.bullets || []).join(" ")} ${t.code?.content || ""}`)
        .join(" ");
    case "table":
      return `${block.headers.join(" ")} ${block.rows.map((r) => r.join(" ")).join(" ")}`;
    case "video":
      return `${block.title} ${block.description} ${(block.keySteps || []).join(" ")}`;
    case "screenshot":
      return `${block.alt} ${block.caption}`;
    case "cards":
      return block.items.map((c) => `${c.title} ${c.description}`).join(" ");
  }
}

export function searchDocs(query: string): DocSearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const terms = q.split(/\s+/).filter(Boolean);

  const scored: Array<{ hit: DocSearchHit; score: number }> = [];
  for (const page of DOC_PAGES) {
    const bodyText = page.blocks.map(blockToPlainText).join(" ");
    const haystack = `${page.title} ${page.category} ${page.description} ${bodyText}`.toLowerCase();
    const matchesAll = terms.every((t) => haystack.includes(t));
    if (!matchesAll) continue;

    let score = 0;
    const titleLower = page.title.toLowerCase();
    const descLower = page.description.toLowerCase();
    for (const t of terms) {
      if (titleLower.includes(t)) score += 6;
      if (descLower.includes(t)) score += 3;
      score += 1;
    }

    const bodyLower = bodyText.toLowerCase();
    const firstIdx = bodyLower.indexOf(terms[0]);
    let snippet = page.description;
    if (firstIdx >= 0) {
      const start = Math.max(0, firstIdx - 42);
      const end = Math.min(bodyText.length, firstIdx + 115);
      snippet = (start > 0 ? "..." : "") + bodyText.slice(start, end).trim() + (end < bodyText.length ? "..." : "");
    }

    scored.push({
      score,
      hit: {
        slug: page.slug,
        category: page.category,
        title: page.title,
        description: page.description,
        snippet,
      },
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 10).map((s) => s.hit);
}
