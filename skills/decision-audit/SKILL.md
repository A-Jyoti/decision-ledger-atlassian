---
name: decision-audit
description: Audit organizational decisions for staleness, expired review dates, and drifted Jira issue states, and guide human-approved reviews.
allowed-tools: find-decisions check-staleness mark-decision-reviewed
---

# Decision Staleness Audit Playbook

Follow this deterministic workflow whenever a user asks which decisions are stale, overdue, or impacted by recent Jira changes.

## Steps
1. Use `find-decisions` to locate matching decisions when the user asks about a specific topic, owner, or Jira issue key.
2. Call `check-staleness` with `runLiveScan: true` (or specify `decisionId` if the user named one) to evaluate review dates and live Jira issue state changes.
3. Group results into:
   - **STALE** (review date passed or linked Jira work changed/blocked)
   - **NEEDS_REVIEW** (within 14 days of review date)
   - **FRESH** (valid and aligned with Jira state)
3. For each `STALE` or `NEEDS_REVIEW` decision, state:
   - Decision ID and Title
   - Accountable Owner and Review Date
   - Exact staleness trigger reasons (e.g., linked Jira key state or overdue review)
   - Key assumptions that may now be invalidated
4. Offer to run `mark-decision-reviewed` once the user confirms whether the decision remains valid or should be marked `SUPERSEDED`.
