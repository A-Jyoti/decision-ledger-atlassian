# Decision Ledger — Codegeist 2026

> **Core Track:** Business Teams  
> **Bonus Targets:** Best Teamwork Graph Integration · Best Agents (Rovo) · Best App with Atlassian MCP  
> **Platform:** Runs on Atlassian (Forge `nodejs24.x`, UI Kit, `@forge/kvs`, `@forge/events`, `@forge/api`)

**Decision Ledger** eliminates reopened cross-functional debates by turning Confluence `/decision` records into live, staleness-aware governance linked to Jira work items, traversed live via **Teamwork Graph**, reasoned over by **Decision Guardian** (`rovo:agent` + `rovo:skill` + deterministic `rovo:action`), and exposed to external AI assistants via **`rovo:mcp`**.

---

## Architecture & Atlassian Modules

- **`macro` (`/decision`)** — Confluence macro ([src/frontend/macro.jsx](file:///c:/atlassian-hackathon-1/src/frontend/macro.jsx)) for inline decision capture or one-click linking of existing decisions (Owner, Rationale, Alternatives Rejected, Assumptions, Review Date, Linked Jira Keys).
- **`confluence:spacePage` (`Decision Ledger`)** — Space-wide ledger ([src/frontend/spacePage.jsx](file:///c:/atlassian-hackathon-1/src/frontend/spacePage.jsx)) with KPI counts, search/filter, one-click **Seed Demo Data**, **Scan Staleness**, **Queue Async Audit**, **Graph Proof** inspector, and **Audit Trail**.
- **`jira:issuePanel` (`Governing Decisions`)** — Jira issue/epic panel ([src/frontend/issuePanel.jsx](file:///c:/atlassian-hackathon-1/src/frontend/issuePanel.jsx)) showing governing decisions, live freshness badges (`FRESH`, `NEEDS_REVIEW`, `STALE`, `SUPERSEDED`), staleness trigger reasons, and one-click `rovo.open()` launch.
- **`scheduledTrigger` + `consumer` (`@forge/events`)** — Hourly staleness scan + async Forge Queue worker (`staleness-audit-queue`) checking review dates and live Jira issue state drift.
- **`requestTeamworkGraph()` (`Teamwork Graph API`)** — Curated GraphQL queries (`DecisionLedger_UserWork` -> `atlassianUserWorkItems`, `DecisionLedger_RecentPages` -> `atlassianUserRecentlyViewed`) with granular `read:graph:*` scopes, transparent **Graph Proof** query/result viewer, and deterministic Jira/Confluence REST fallback.
- **`rovo:agent` (`Decision Guardian`) + `rovo:skill` (`SKILL.md`) + `rovo:action`** — Grounded AI teammate executing `decision-audit` and `decision-lineage` playbooks over 5 deterministic, validated Forge actions (`find-decisions`, `check-staleness`, `explain-decision-graph`, `record-decision`, `mark-decision-reviewed`).
- **`rovo:mcp` (`Decision Ledger MCP`)** — Exposes all 5 deterministic tools to external MCP clients (Claude, Cursor, Antigravity) over OAuth 2.1 at `https://mcp.atlassian.com/forge/dd2c27df-4ae1-4095-a821-aa1a4d8c9402`.

---

## Judge Setup & Testing Guide (< 2 Minutes)

1. **Install the App:** Use the Devpost submission install link and install **Decision Ledger** into both **Jira** and **Confluence** on your Atlassian Cloud site (approve the requested Jira, Confluence, Storage, and `read:graph:*` scopes).
2. **Seed Demo Data in One Click:**
   - Open **Confluence -> Any Space -> Space apps -> Decision Ledger** (or open any **Jira Issue -> View app actions -> Governing Decisions**).
   - Click **Seed Demo Data** to populate 3 synthetic cross-functional decisions (`DEC-101` Fresh, `DEC-102` Stale overdue review, `DEC-103` Needs Review) automatically linked to real Jira issues in your workspace.
3. **Verify Teamwork Graph (`Graph Proof`):**
   - Click **Graph Proof** on `DEC-101` to inspect the live `TEAMWORK GRAPH LIVE` traversal (`atlassianUserWorkItems` + `atlassianUserRecentlyViewed`), nodes, edges, and GraphQL query.
4. **Verify Confluence `/decision` Macro:**
   - Edit any Confluence page, type `/decision`, select **Decision Record (/decision)**, and either click **Link DEC-101** or create a new decision inline, then publish.
5. **Verify Jira Drift & Rovo Agent (`Decision Guardian`):**
   - Open the linked Jira issue -> **Governing Decisions** -> click **Re-Check Staleness** -> click **Ask Decision Guardian**.
   - Ask: *"Show Teamwork Graph lineage for DEC-101 and tell me why we chose Vendor B"* and watch `Decision Guardian` invoke `Read Skills for agents`, `Find Decisions`, `Check Decision Staleness`, and `Explain Decision Graph`.
6. **Verify External MCP (`rovo:mcp`):**
   - In **Atlassian Admin -> Apps -> Sites -> `<your-site>` -> Connected apps -> Decision Ledger -> View app details** (`Jira` or `Confluence`), scroll to **TOOLS -> Expose tools to MCP-compatible apps** and click **Enable tools**.
   - Connect any OAuth 2.1 MCP client to `https://mcp.atlassian.com/forge/dd2c27df-4ae1-4095-a821-aa1a4d8c9402` and call `find-decisions`, `check-staleness`, or `explain-decision-graph`.

---

## Local Development & Deployment

```powershell
npm test
forge lint
forge deploy -e production
forge install -p Jira -s <your-site>.atlassian.net -e production
forge install -p Confluence -s <your-site>.atlassian.net -e production
```
