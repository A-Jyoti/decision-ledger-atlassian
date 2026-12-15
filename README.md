# Decision Ledger — Codegeist 2026

> **Track:** Business Teams  
> **Bonus Targets:** Best Teamwork Graph Integration · Best Agents (Rovo) · Best App with Atlassian MCP  
> **Platform:** Runs on Atlassian (Forge `nodejs24.x`, UI Kit, `@forge/kvs`, `@forge/events`, `@forge/api`)

**Decision Ledger** eliminates reopened cross-functional debates by turning Confluence `/decision` records into live, staleness-aware governance linked to Jira epics and issues, traversed by **Teamwork Graph**, reasoned over by **Decision Guardian** (`rovo:agent` + `rovo:skill` + deterministic `rovo:action`), and exposed to external AI assistants via **`rovo:mcp`**.

---

## Architecture & Atlassian Modules

- **`macro` (`/decision`)** — Confluence macro (`src/frontend/macro.jsx`) to capture structured decisions (Owner, Rationale, Alternatives Rejected, Assumptions, Review Date, Linked Jira Keys).
- **`confluence:spacePage` (`Decision Ledger`)** — Space-wide ledger (`src/frontend/spacePage.jsx`) with KPI counts, search/filter, one-click **Seed Demo Data**, **Graph Proof** inspector, and **Audit Trail**.
- **`jira:issuePanel` (`Governing Decisions`)** — Jira issue/epic panel (`src/frontend/issuePanel.jsx`) showing governing decisions, live freshness badges (`FRESH`, `NEEDS_REVIEW`, `STALE`, `SUPERSEDED`), staleness trigger reasons, and one-click `rovo.open()` launch.
- **`scheduledTrigger` + `consumer` (`@forge/events`)** — Hourly background staleness scan checking review dates and live Jira issue state changes via Forge async Queue (`900s` consumer budget).
- **`requestTeamworkGraph()` (`Teamwork Graph API`)** — Curated GraphQL queries (`confluencePageOwners`, `confluencePageContributors`, `atlassianUserWorkItems`, `atlassianUserContent`) with granular `read:graph:*` scopes, transparent **Graph Proof** query/result viewer, and deterministic Jira/Confluence REST fallback.
- **`rovo:agent` (`Decision Guardian`) + `rovo:skill` (`SKILL.md`) + `rovo:action`** — Grounded AI teammate executing `decision-audit` and `decision-lineage` playbooks over 5 deterministic, validated Forge actions (`find-decisions`, `check-staleness`, `explain-decision-graph`, `record-decision`, `mark-decision-reviewed`).
- **`rovo:mcp` (`Decision Ledger MCP`)** — Exposes all 5 deterministic tools to external MCP clients (Claude, Cursor, Antigravity) over OAuth 2.1 at `https://mcp.atlassian.com/forge/<appId>`.

---

## Quick Start & Deployment

1. **Authenticate & Register**
   ```powershell
   forge login
   forge register
   ```
2. **Lint, Deploy, and Install**
   ```powershell
   npm test
   forge lint
   forge deploy
   forge install
   ```
   Select both **Jira** and **Confluence** on your Atlassian Cloud site.
3. **Seed Demo Data (Sub-Minute Judge Flow)**
   - Open **Confluence -> Space Apps -> Decision Ledger** (or any **Jira Issue -> Governing Decisions** panel).
   - Click **Seed Demo Data** to populate 3 synthetic cross-functional decisions (`DEC-101` Fresh, `DEC-102` Stale overdue review, `DEC-103` Needs Review) automatically linked to live workspace Jira issues and Confluence pages.
   - Click **Graph Proof** to inspect live Teamwork Graph queries/nodes/edges, or click **Ask Decision Guardian** to open Rovo Chat with context prefilled.

---

## Local Verification

```powershell
npm test
```
