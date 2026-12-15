import React from 'react';
import {
  Box,
  Button,
  CodeBlock,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Stack,
  Tag,
  TagGroup,
  Text,
  xcss,
} from '@forge/react';
import { rovo } from '@forge/bridge';

const cardStyle = xcss({
  padding: 'space.150',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
  backgroundColor: 'elevation.surface.raised',
});

const proofStyle = xcss({
  padding: 'space.150',
  borderColor: 'color.border.accent.blue',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
  backgroundColor: 'color.background.information',
});

const STATUS_APPEARANCE = {
  FRESH: 'success',
  NEEDS_REVIEW: 'inprogress',
  STALE: 'removed',
  SUPERSEDED: 'default',
};

export function StatusLozenge({ status }) {
  const appearance = STATUS_APPEARANCE[status] || 'default';
  return <Lozenge appearance={appearance}>{status || 'UNKNOWN'}</Lozenge>;
}

/**
 * Open Rovo Chat prefilled with a context-aware prompt for Decision Guardian.
 */
export async function openDecisionGuardian(prompt) {
  try {
    const enabled = await rovo.isEnabled();
    if (enabled) {
      await rovo.open({
        type: 'forge',
        agentKey: 'decision-guardian-agent',
        agentName: 'Decision Guardian',
        prompt,
      });
      return { ok: true };
    }
    await rovo.open({ type: 'default', prompt });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || 'Unable to open Rovo on this site.' };
  }
}

export function GraphProofPanel({ graphProof, onClose }) {
  if (!graphProof) return null;

  const isGraphMode = graphProof.mode === 'teamwork-graph';

  return (
    <Box xcss={proofStyle}>
      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center">
          <Inline space="space.100" alignBlock="center">
            <Heading as="h4">Graph Proof: {graphProof.decisionId}</Heading>
            <Lozenge appearance={isGraphMode ? 'success' : 'moved'}>
              {isGraphMode ? 'TEAMWORK GRAPH LIVE' : 'REST LINEAGE FALLBACK'}
            </Lozenge>
            <Text>Latency: {graphProof.latencyMs}ms</Text>
          </Inline>
          {onClose && (
            <Button appearance="subtle" onClick={onClose}>
              Hide
            </Button>
          )}
        </Inline>

        <Text>
          Nodes ({graphProof.nodes?.length || 0}) & Edges ({graphProof.edges?.length || 0}):
        </Text>

        <TagGroup>
          {(graphProof.nodes || []).map((n) => (
            <Tag key={n.id} text={`${n.type}: ${n.label} [${n.status}]`} />
          ))}
        </TagGroup>

        {(graphProof.edges || []).map((edge, idx) => (
          <Text key={`${edge.from}-${edge.to}-${idx}`}>
            • {edge.from} --[{edge.relation}]--&gt; {edge.to}
          </Text>
        ))}

        {graphProof.queryText && (
          <CodeBlock language="graphql" text={graphProof.queryText} />
        )}

        {(graphProof.diagnostics || []).length > 0 && (
          <Text>Diagnostics: {graphProof.diagnostics.join(' | ')}</Text>
        )}
      </Stack>
    </Box>
  );
}

export function DecisionCard({
  decision,
  onInspectGraph,
  onMarkReviewed,
  onAskRovo,
  compact = false,
}) {
  return (
    <Box xcss={cardStyle}>
      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center">
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance="new">{decision.id}</Lozenge>
            <Heading as="h4">{decision.title}</Heading>
          </Inline>
          <StatusLozenge status={decision.status} />
        </Inline>

        {decision.summary && <Text>{decision.summary}</Text>}

        <Inline space="space.200">
          <Text>Owner: {decision.ownerName}</Text>
          <Text>Team: {decision.ownerTeam || 'Cross-Functional'}</Text>
          <Text>Review Date: {decision.reviewDate}</Text>
        </Inline>

        {(decision.linkedIssueKeys || []).length > 0 && (
          <Inline space="space.100" alignBlock="center">
            <Text>Linked Jira:</Text>
            <TagGroup>
              {decision.linkedIssueKeys.map((k) => (
                <Tag key={k} text={k} color="blue" />
              ))}
            </TagGroup>
          </Inline>
        )}

        {!compact && (decision.alternatives || []).length > 0 && (
          <Text>Alternatives Rejected: {decision.alternatives.join('; ')}</Text>
        )}

        {!compact && (decision.assumptions || []).length > 0 && (
          <Text>Key Assumptions: {decision.assumptions.join('; ')}</Text>
        )}

        {(decision.stalenessReasons || []).length > 0 && (
          <SectionMessage
            appearance={decision.status === 'STALE' ? 'error' : 'warning'}
            title={decision.status === 'STALE' ? 'Decision Flagged Stale' : 'Review Approaching'}
          >
            <Stack space="space.050">
              {decision.stalenessReasons.map((reason, idx) => (
                <Text key={idx}>• {reason}</Text>
              ))}
            </Stack>
          </SectionMessage>
        )}

        <Inline space="space.100">
          {onAskRovo && (
            <Button
              appearance="primary"
              onClick={() =>
                onAskRovo(
                  `Explain decision ${decision.id} ("${decision.title}") using Teamwork Graph and tell me if it is still valid.`
                )
              }
            >
              Ask Decision Guardian
            </Button>
          )}
          {onInspectGraph && (
            <Button appearance="default" onClick={() => onInspectGraph(decision.id)}>
              Graph Proof
            </Button>
          )}
          {onMarkReviewed && decision.status !== 'FRESH' && (
            <Button appearance="subtle" onClick={() => onMarkReviewed(decision.id)}>
              Mark Reviewed (Fresh)
            </Button>
          )}
        </Inline>
      </Stack>
    </Box>
  );
}
