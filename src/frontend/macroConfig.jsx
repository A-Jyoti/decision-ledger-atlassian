import React from 'react';
import ForgeReconciler, { Label, Stack, Text, Textfield } from '@forge/react';

const MacroConfig = () => {
  return (
    <Stack space="space.100">
      <Label labelFor="decisionId">Existing Decision ID (optional)</Label>
      <Textfield
        name="decisionId"
        id="decisionId"
        placeholder="e.g., DEC-101 (leave blank to create new)"
      />
      <Text>
        Link this Confluence /decision macro to an existing Decision ID, or leave blank to capture a
        new decision inline.
      </Text>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <MacroConfig />
  </React.StrictMode>
);
