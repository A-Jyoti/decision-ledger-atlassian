---
name: decision-lineage
description: Trace why a decision was made across Confluence pages, Jira epics, and accountable owners using Teamwork Graph.
allowed-tools: find-decisions explain-decision-graph
---

# Decision Lineage & Teamwork Graph Playbook

Follow this workflow whenever a user asks why a past decision was chosen, what alternatives were considered, or who owns it across Jira and Confluence.

## Steps
1. Call `find-decisions` using the user's topic keyword, decision ID, or Jira issue key.
2. For the matching decision(s), call `explain-decision-graph` with the `decisionId`.
3. Present a clear executive summary containing:
   - **What was decided** and **why** (summary + rejected alternatives + assumptions)
   - **Current validity** (`FRESH`, `NEEDS_REVIEW`, `STALE`, `SUPERSEDED`) and any staleness warnings
   - **Cross-product graph lineage**: linked Jira epics/issues (with live status), Confluence page ownership/contributors, and query mode (`teamwork-graph` or `rest-fallback`).
