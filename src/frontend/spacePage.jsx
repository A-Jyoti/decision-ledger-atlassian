import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  EmptyState,
  Heading,
  Inline,
  Label,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  TextArea,
  Textfield,
  useProductContext,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import {
  DecisionCard,
  GraphProofPanel,
  openDecisionGuardian,
} from './components/uiHelpers.jsx';

const kpiCardStyle = xcss({
  padding: 'space.150',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
  backgroundColor: 'elevation.surface.sunken',
});

const SpacePageApp = () => {
  const context = useProductContext();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [decisions, setDecisions] = useState([]);
  const [auditLog, setAuditLog] = useState([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [graphProof, setGraphProof] = useState(null);
  const [notice, setNotice] = useState(null);
  const [showCreate, setShowCreate] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newOwner, setNewOwner] = useState('');
  const [newSummary, setNewSummary] = useState('');
  const [newAlts, setNewAlts] = useState('');
  const [newAssumptions, setNewAssumptions] = useState('');
  const [newReviewDate, setNewReviewDate] = useState(
    new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10)
  );
  const [newIssueKeys, setNewIssueKeys] = useState('');

  const loadLedger = async (q = query, st = statusFilter) => {
    setLoading(true);
    try {
      const res = await invoke('getSpaceLedger', { query: q, status: st });
      setDecisions(res?.decisions || []);
      setAuditLog(res?.auditLog || []);
    } catch (err) {
      setNotice({ appearance: 'error', text: err?.message || 'Failed to load Decision Ledger.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (context) {
      loadLedger('', 'ALL');
    }
  }, [Boolean(context)]);

  const handleSeedDemo = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await invoke('seedDemoData', {});
      setDecisions(res?.decisions || []);
      setNotice({
        appearance: 'success',
        text: `Seeded ${res?.seededCount || 0} cross-functional decisions linked to ${res?.discoveredContext?.primaryIssueKey || 'workspace issues'}.`,
      });
      await loadLedger(query, statusFilter);
    } finally {
      setBusy(false);
    }
  };

  const handleScanStaleness = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await invoke('runStalenessScan', {});
      setNotice({
        appearance: 'information',
        text: `Scanned ${res?.scanned || 0} decision(s); ${res?.updated || 0} status update(s) detected.`,
      });
      await loadLedger(query, statusFilter);
    } finally {
      setBusy(false);
    }
  };

  const handleQueueScan = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await invoke('enqueueBackgroundScan', {});
      if (res?.queued) {
        setNotice({
          appearance: 'success',
          text: `Queued async Forge Queue audit job (${res?.jobId}).`,
        });
      } else {
        setNotice({
          appearance: 'error',
          text: `Queue error: ${res?.error || 'Unable to enqueue background audit.'}`,
        });
      }
    } catch (err) {
      setNotice({
        appearance: 'error',
        text: err?.message || 'Unable to enqueue background audit.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleInspectGraph = async (decisionId) => {
    setBusy(true);
    try {
      const res = await invoke('getGraphProof', { decisionId });
      if (res?.ok) {
        setGraphProof(res.graphProof);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleMarkReviewed = async (decisionId) => {
    setBusy(true);
    try {
      const res = await invoke('markReviewed', {
        decisionId,
        newStatus: 'FRESH',
        reviewNotes: 'Re-certified in Space Decision Ledger.',
      });
      if (res?.ok) {
        setNotice({ appearance: 'success', text: `${decisionId} marked FRESH.` });
        await loadLedger(query, statusFilter);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async () => {
    if (!newTitle.trim()) return;
    setBusy(true);
    try {
      const res = await invoke('saveDecision', {
        title: newTitle,
        ownerName: newOwner || 'Cross-Functional Owner',
        summary: newSummary,
        alternatives: newAlts,
        assumptions: newAssumptions,
        reviewDate: newReviewDate,
        linkedIssueKeys: newIssueKeys,
      });
      if (res?.ok) {
        setNewTitle('');
        setNewOwner('');
        setNewSummary('');
        setNewAlts('');
        setNewAssumptions('');
        setNewIssueKeys('');
        setShowCreate(false);
        setNotice({ appearance: 'success', text: `Created ${res.decision.id}.` });
        await loadLedger(query, statusFilter);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAskRovo = async (prompt) => {
    const res = await openDecisionGuardian(prompt);
    if (!res.ok) {
      setNotice({ appearance: 'warning', text: res.error });
    }
  };

  const counts = decisions.reduce(
    (acc, d) => {
      acc.total += 1;
      acc[d.status] = (acc[d.status] || 0) + 1;
      return acc;
    },
    { total: 0, FRESH: 0, NEEDS_REVIEW: 0, STALE: 0 }
  );

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        <Stack space="space.050">
          <Heading as="h2">Decision Ledger</Heading>
          <Text>
            Cross-functional decision memory across Confluence, Jira, Teamwork Graph, and Rovo.
          </Text>
        </Stack>
        <Inline space="space.100">
          <Button appearance="primary" onClick={() => setShowCreate(!showCreate)}>
            {showCreate ? 'Close Form' : '+ Record Decision'}
          </Button>
          <Button appearance="default" onClick={handleScanStaleness} isDisabled={busy}>
            Scan Staleness
          </Button>
          <Button appearance="subtle" onClick={handleQueueScan} isDisabled={busy}>
            Queue Async Audit
          </Button>
          <Button appearance="subtle" onClick={handleSeedDemo} isDisabled={busy}>
            Seed Demo Data
          </Button>
        </Inline>
      </Inline>

      {notice && (
        <SectionMessage appearance={notice.appearance}>
          <Text>{notice.text}</Text>
        </SectionMessage>
      )}

      <Inline space="space.150">
        <Box xcss={kpiCardStyle}>
          <Inline space="space.100" alignBlock="center">
            <Text>Total Decisions</Text>
            <Badge appearance="primary">{counts.total}</Badge>
          </Inline>
        </Box>
        <Box xcss={kpiCardStyle}>
          <Inline space="space.100" alignBlock="center">
            <Text>Fresh</Text>
            <Badge appearance="added">{counts.FRESH}</Badge>
          </Inline>
        </Box>
        <Box xcss={kpiCardStyle}>
          <Inline space="space.100" alignBlock="center">
            <Text>Needs Review</Text>
            <Badge appearance="important">{counts.NEEDS_REVIEW}</Badge>
          </Inline>
        </Box>
        <Box xcss={kpiCardStyle}>
          <Inline space="space.100" alignBlock="center">
            <Text>Stale</Text>
            <Badge appearance="removed">{counts.STALE}</Badge>
          </Inline>
        </Box>
      </Inline>

      {showCreate && (
        <Box xcss={kpiCardStyle}>
          <Stack space="space.100">
            <Heading as="h3">New Decision Record</Heading>
            <Textfield
              placeholder="Decision Title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
            />
            <Inline space="space.100">
              <Textfield
                placeholder="Owner (e.g., Maya Chen)"
                value={newOwner}
                onChange={(e) => setNewOwner(e.target.value)}
              />
              <Textfield
                placeholder="Review Date (YYYY-MM-DD)"
                value={newReviewDate}
                onChange={(e) => setNewReviewDate(e.target.value)}
              />
              <Textfield
                placeholder="Linked Jira Keys (e.g., BIZ-1)"
                value={newIssueKeys}
                onChange={(e) => setNewIssueKeys(e.target.value)}
              />
            </Inline>
            <TextArea
              placeholder="Summary & rationale"
              value={newSummary}
              onChange={(e) => setNewSummary(e.target.value)}
            />
            <Inline space="space.100">
              <Textfield
                placeholder="Alternatives (comma-separated)"
                value={newAlts}
                onChange={(e) => setNewAlts(e.target.value)}
              />
              <Textfield
                placeholder="Assumptions (comma-separated)"
                value={newAssumptions}
                onChange={(e) => setNewAssumptions(e.target.value)}
              />
            </Inline>
            <Button appearance="primary" onClick={handleCreate} isDisabled={busy || !newTitle.trim()}>
              Save to Ledger
            </Button>
          </Stack>
        </Box>
      )}

      <GraphProofPanel graphProof={graphProof} onClose={() => setGraphProof(null)} />

      <Tabs id="ledger-tabs">
        <TabList>
          <Tab>Decisions ({decisions.length})</Tab>
          <Tab>Audit Trail ({auditLog.length})</Tab>
        </TabList>

        <TabPanel>
          <Stack space="space.150">
            <Inline space="space.150" alignBlock="end">
              <Box>
                <Label labelFor="search-q">Search Decisions</Label>
                <Textfield
                  id="search-q"
                  placeholder="Keyword, owner, Jira key..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </Box>
              <Box>
                <Label labelFor="status-sel">Status</Label>
                <Select
                  id="status-sel"
                  value={{ label: statusFilter, value: statusFilter }}
                  onChange={(opt) => {
                    const next = opt?.value || 'ALL';
                    setStatusFilter(next);
                    loadLedger(query, next);
                  }}
                  options={[
                    { label: 'ALL', value: 'ALL' },
                    { label: 'FRESH', value: 'FRESH' },
                    { label: 'NEEDS_REVIEW', value: 'NEEDS_REVIEW' },
                    { label: 'STALE', value: 'STALE' },
                    { label: 'SUPERSEDED', value: 'SUPERSEDED' },
                  ]}
                />
              </Box>
              <Button appearance="default" onClick={() => loadLedger(query, statusFilter)}>
                Apply Filter
              </Button>
            </Inline>

            {loading ? (
              <Spinner size="medium" />
            ) : decisions.length === 0 ? (
              <EmptyState
                header="No decisions in this ledger yet"
                description="Seed realistic cross-functional decisions in one click or insert /decision on any Confluence page."
                primaryAction={
                  <Button appearance="primary" onClick={handleSeedDemo} isDisabled={busy}>
                    Seed Demo Decisions
                  </Button>
                }
              />
            ) : (
              <Stack space="space.150">
                {decisions.map((d) => (
                  <DecisionCard
                    key={d.id}
                    decision={d}
                    onInspectGraph={handleInspectGraph}
                    onMarkReviewed={handleMarkReviewed}
                    onAskRovo={handleAskRovo}
                  />
                ))}
              </Stack>
            )}
          </Stack>
        </TabPanel>

        <TabPanel>
          <Stack space="space.100">
            {auditLog.length === 0 ? (
              <Text>No audit events recorded yet.</Text>
            ) : (
              auditLog.map((ev, idx) => (
                <Text key={idx}>
                  [{ev.timestamp}] {ev.type} ({ev.actor}) — {ev.message}
                </Text>
              ))
            )}
          </Stack>
        </TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <SpacePageApp />
  </React.StrictMode>
);
