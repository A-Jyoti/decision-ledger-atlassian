import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  EmptyState,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import {
  DecisionCard,
  GraphProofPanel,
  openDecisionGuardian,
} from './components/uiHelpers.jsx';

const IssuePanelApp = () => {
  const context = useProductContext();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState({ issueKey: '', liveIssue: null, governingDecisions: [] });
  const [graphProof, setGraphProof] = useState(null);
  const [notice, setNotice] = useState(null);

  const loadPanel = async () => {
    setLoading(true);
    try {
      const res = await invoke('getIssueDecisions', {});
      setData(res || { issueKey: '', liveIssue: null, governingDecisions: [] });
    } catch (err) {
      setNotice({ appearance: 'error', text: err?.message || 'Failed to load governing decisions.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (context) {
      loadPanel();
    }
  }, [Boolean(context)]);

  const handleSeedForIssue = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await invoke('seedDemoData', { issueKey: data.issueKey });
      setNotice({
        appearance: 'success',
        text: `Seeded ${res?.seededCount || 0} decisions linked to ${data.issueKey || 'this issue'}.`,
      });
      await loadPanel();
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
        text: `Staleness scan complete: ${res?.updated || 0} decision(s) updated.`,
      });
      await loadPanel();
    } finally {
      setBusy(false);
    }
  };

  const handleInspectGraph = async (decisionId) => {
    setBusy(true);
    try {
      const res = await invoke('getGraphProof', { decisionId });
      if (res?.ok) setGraphProof(res.graphProof);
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
        reviewNotes: `Re-verified on Jira issue ${data.issueKey}.`,
      });
      if (res?.ok) {
        setNotice({ appearance: 'success', text: `${decisionId} marked FRESH.` });
        await loadPanel();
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

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="medium" />
        <Text>Checking governing decisions for this issue...</Text>
      </Inline>
    );
  }

  const governing = data.governingDecisions || [];

  return (
    <Stack space="space.150">
      <Inline spread="space-between" alignBlock="center">
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance="inprogress">{data.issueKey || 'ISSUE'}</Lozenge>
          {data.liveIssue?.statusName && (
            <Text>Live Status: {data.liveIssue.statusName}</Text>
          )}
        </Inline>
        <Inline space="space.100">
          <Button appearance="default" onClick={handleScanStaleness} isDisabled={busy}>
            Re-Check Staleness
          </Button>
          <Button
            appearance="primary"
            onClick={() =>
              handleAskRovo(
                `What decisions govern Jira issue ${data.issueKey}, and are any of them stale?`
              )
            }
          >
            Ask Decision Guardian
          </Button>
        </Inline>
      </Inline>

      {notice && (
        <SectionMessage appearance={notice.appearance}>
          <Text>{notice.text}</Text>
        </SectionMessage>
      )}

      <GraphProofPanel graphProof={graphProof} onClose={() => setGraphProof(null)} />

      {governing.length === 0 ? (
        <EmptyState
          header={`No governing decisions linked to ${data.issueKey || 'this issue'} yet`}
          description="Seed synthetic cross-functional decisions linked to this Jira issue to test Rovo Agent, Teamwork Graph Proof, and staleness detection."
          primaryAction={
            <Button appearance="primary" onClick={handleSeedForIssue} isDisabled={busy}>
              Seed Demo Decisions for {data.issueKey || 'Issue'}
            </Button>
          }
        />
      ) : (
        <Stack space="space.150">
          {governing.map((d) => (
            <DecisionCard
              key={d.id}
              decision={d}
              compact={true}
              onInspectGraph={handleInspectGraph}
              onMarkReviewed={handleMarkReviewed}
              onAskRovo={handleAskRovo}
            />
          ))}
        </Stack>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <IssuePanelApp />
  </React.StrictMode>
);
