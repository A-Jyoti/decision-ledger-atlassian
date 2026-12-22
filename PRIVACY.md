# Privacy Policy — Decision Ledger

**Effective Date:** December 22, 2026  
**Contact:** `arka.jyoti.dey2005@gmail.com`

## 1. Runs on Atlassian Architecture
**Decision Ledger** is built natively on **Atlassian Forge** and is eligible for the **Runs on Atlassian** program. All application logic executes within Atlassian-hosted Forge infrastructure, with zero external backend servers or third-party data egress.

## 2. Data Stored & Processed
- **Decision Records:** Decision titles, rationales, owner display names, rejected alternatives, assumptions, review dates, linked Jira issue keys, Confluence page IDs, and governance audit logs created by users or via the one-click synthetic demo seeder are stored exclusively in Atlassian-hosted Forge Key-Value Storage (`@forge/kvs`).
- **Live Atlassian Context:** Jira issue summaries/statuses, Confluence page metadata, and Teamwork Graph relationships are queried on demand using Atlassian-scoped APIs (`api.asUser()` / `api.asApp()`) respecting Atlassian Cloud permissions.
- **No External Personal Data Storage:** Decision Ledger does not collect, export, or sell personal data outside your Atlassian Cloud site.

## 3. Data Retention & Deletion
All stored records reside inside your site's Forge app storage and are automatically deleted if the app is uninstalled from your Atlassian Cloud site.

## 4. Support
For privacy or data questions, contact `arka.jyoti.dey2005@gmail.com`.
