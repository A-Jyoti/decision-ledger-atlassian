import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  Label,
  SectionMessage,
  Spinner,
  Stack,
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

const formBoxStyle = xcss({
  padding: 'space.200',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
  backgroundColor: 'elevation.surface',
});

const MacroApp = () => {
  const context = useProductContext();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [decision, setDecision] = useState(null);
  const [availableDecisions, setAvailableDecisions] = useState([]);
  const [graphProof, setGraphProof] = useState(null);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState(null);

  const [title, setTitle] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [summary, setSummary] = useState('');
  const [alternatives, setAlternatives] = useState('');
  const [assumptions, setAssumptions] = useState('');
  const [reviewDate, setReviewDate] = useState(
    new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10)
  );
  const [linkedIssueKeys, setLinkedIssueKeys] = useState('');

  const loadMacro = async () => {
    setLoading(true);
    try {
      const res = await invoke('getMacroDecision', {});
      setDecision(res?.decision || null);
      setAvailableDecisions(res?.availableDecisions || []);
      if (res?.decision) {
        setTitle(res.decision.title || '');
        setOwnerName(res.decision.ownerName || '');
        setSummary(res.decision.summary || '');
        setAlternatives((res.decision.alternatives || []).join(', '));
        setAssumptions((res.decision.assumptions || []).join(', '));
        setReviewDate(res.decision.reviewDate || reviewDate);
        setLinkedIssueKeys((res.decision.linkedIssueKeys || []).join(', '));
      }
    } catch (err) {
      setNotice({ appearance: 'error', text: err?.message || 'Failed to load decision.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (context) {
      loadMacro();
    }
  }, [Boolean(context)]);

  const handleSave = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await invoke('saveDecision', {
        id: decision?.id,
        title,
        ownerName,
        summary,
        alternatives,
        assumptions,
        reviewDate,
        linkedIssueKeys,
      });
      if (res?.ok) {
        setDecision(res.decision);
        setEditing(false);
        setNotice({ appearance: 'success', text: `Saved ${res.decision.id} to Decision Ledger.` });
      }
    } catch (err) {
      setNotice({ appearance: 'error', text: err?.message || 'Failed to save decision.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSeedDemo = async () => {
    setSaving(true);
    try {
      const res = await invoke('seedDemoData', {});
      if (res?.decisions?.[0]) {
        const linked = await invoke('linkMacroDecision', { decisionId: res.decisions[0].id });
        setDecision(linked?.decision || res.decisions[0]);
        setNotice({
          appearance: 'success',
          text: `Seeded ${res.seededCount} demo decisions and attached ${res.decisions[0].id}.`,
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleLinkExisting = async (decisionId) => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await invoke('linkMacroDecision', { decisionId });
      if (res?.ok) {
        setDecision(res.decision);
        setEditing(false);
        setNotice({ appearance: 'success', text: `Linked ${res.decision.id} to this page.` });
      } else {
        setNotice({ appearance: 'error', text: res?.error || 'Failed to link decision.' });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleInspectGraph = async (decisionId) => {
    const res = await invoke('getGraphProof', { decisionId });
    if (res?.ok) {
      setGraphProof(res.graphProof);
    }
  };

  const handleMarkReviewed = async (decisionId) => {
    const res = await invoke('markReviewed', {
      decisionId,
      newStatus: 'FRESH',
      reviewNotes: 'Re-verified directly from Confluence /decision macro.',
    });
    if (res?.ok) {
      setDecision(res.decision);
      setNotice({ appearance: 'success', text: `${decisionId} marked FRESH.` });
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
        <Text>Loading Decision Record...</Text>
      </Inline>
    );
  }

  return (
    <Stack space="space.150">
      {notice && (
        <SectionMessage appearance={notice.appearance}>
          <Text>{notice.text}</Text>
        </SectionMessage>
      )}

      {decision && !editing ? (
        <Stack space="space.100">
          <DecisionCard
            decision={decision}
            onInspectGraph={handleInspectGraph}
            onMarkReviewed={handleMarkReviewed}
            onAskRovo={handleAskRovo}
          />
          <Inline space="space.100">
            <Button appearance="subtle" onClick={() => setEditing(true)}>
              Edit Decision Record
            </Button>
          </Inline>
          <GraphProofPanel graphProof={graphProof} onClose={() => setGraphProof(null)} />
        </Stack>
      ) : (
        <Box xcss={formBoxStyle}>
          <Stack space="space.150">
            <Inline spread="space-between" alignBlock="center">
              <Heading as="h3">
                {decision ? `Edit ${decision.id}` : 'Record Cross-Functional Decision (/decision)'}
              </Heading>
              {!decision && (
                <Button appearance="subtle" onClick={handleSeedDemo} isDisabled={saving}>
                  Seed Demo Decisions
                </Button>
              )}
            </Inline>

            {!decision && availableDecisions.length > 0 && (
              <Stack space="space.075">
                <Text>Quick-link an existing decision:</Text>
                <Inline space="space.100">
                  {availableDecisions.slice(0, 4).map((item) => (
                    <Button
                      key={item.id}
                      appearance="default"
                      isDisabled={saving}
                      onClick={() => handleLinkExisting(item.id)}
                    >
                      Link {item.id} ({item.status})
                    </Button>
                  ))}
                </Inline>
              </Stack>
            )}

            <Box>
              <Label labelFor="dec-title">Decision Title</Label>
              <Textfield
                id="dec-title"
                value={title}
                placeholder="e.g., Select Vendor B for Billing Integration"
                onChange={(e) => setTitle(e.target.value)}
              />
            </Box>

            <Inline space="space.150">
              <Box>
                <Label labelFor="dec-owner">Owner</Label>
                <Textfield
                  id="dec-owner"
                  value={ownerName}
                  placeholder="e.g., Maya Chen (Finance Ops)"
                  onChange={(e) => setOwnerName(e.target.value)}
                />
              </Box>
              <Box>
                <Label labelFor="dec-review">Review Date (YYYY-MM-DD)</Label>
                <Textfield
                  id="dec-review"
                  value={reviewDate}
                  onChange={(e) => setReviewDate(e.target.value)}
                />
              </Box>
            </Inline>

            <Box>
              <Label labelFor="dec-summary">Rationale & Context</Label>
              <TextArea
                id="dec-summary"
                value={summary}
                placeholder="Why was this option chosen?"
                onChange={(e) => setSummary(e.target.value)}
              />
            </Box>

            <Box>
              <Label labelFor="dec-alt">Alternatives Considered (comma-separated)</Label>
              <Textfield
                id="dec-alt"
                value={alternatives}
                placeholder="Vendor A, In-house build"
                onChange={(e) => setAlternatives(e.target.value)}
              />
            </Box>

            <Box>
              <Label labelFor="dec-assump">Key Assumptions (comma-separated)</Label>
              <Textfield
                id="dec-assump"
                value={assumptions}
                placeholder="Volume < 250k/yr, SOC2 valid"
                onChange={(e) => setAssumptions(e.target.value)}
              />
            </Box>

            <Box>
              <Label labelFor="dec-jira">Linked Jira Issue / Epic Keys (comma-separated)</Label>
              <Textfield
                id="dec-jira"
                value={linkedIssueKeys}
                placeholder="BIZ-1, BIZ-2"
                onChange={(e) => setLinkedIssueKeys(e.target.value)}
              />
            </Box>

            <Inline space="space.100">
              <Button appearance="primary" onClick={handleSave} isDisabled={saving || !title.trim()}>
                {saving ? 'Saving...' : 'Save Decision Record'}
              </Button>
              {decision && (
                <Button appearance="subtle" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              )}
            </Inline>
          </Stack>
        </Box>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <MacroApp />
  </React.StrictMode>
);
