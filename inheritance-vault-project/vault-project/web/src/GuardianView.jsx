import React, { useState } from "react";
import { useAccount } from "wagmi";
import { useMyGuardianVaults, useVaultStatus, useVoteCancel, useHasVotedCancel } from "./lib/useVault";
import { COLORS, Pill, Button, Panel } from "./ui";

const STATE_META = {
  active: { label: "Protected", color: COLORS.green },
  warning: { label: "Warning period", color: COLORS.amber },
  triggered: { label: "Inheritance initiated", color: COLORS.red },
  finalized: { label: "Finalized", color: COLORS.red },
};

function GuardianVaultCard({ vaultAddress }) {
  const { address } = useAccount();
  const { phase, nextDeadline, isLoading } = useVaultStatus(vaultAddress);
  const { voteCancel, isPending } = useVoteCancel(vaultAddress);
  const { data: hasVoted } = useHasVotedCancel(vaultAddress, address);

  if (isLoading || !phase) {
    return <div style={{ color: COLORS.textDim, fontSize: 13 }}>Loading…</div>;
  }
  const meta = STATE_META[phase];
  const deadlineDate = nextDeadline ? new Date(Number(nextDeadline) * 1000) : null;

  return (
    <div style={{ background: COLORS.bg, border: `1px solid ${COLORS.panelBorder}`, borderRadius: 14, padding: 18, marginBottom: 12 }}>
      <div style={{ fontFamily: "monospace", fontSize: 12, color: COLORS.textDim, marginBottom: 8 }}>
        {vaultAddress.slice(0, 8)}...{vaultAddress.slice(-6)}
      </div>
      <div style={{ marginBottom: 12 }}>
        <Pill color={meta.color}>{meta.label}</Pill>
      </div>
      {deadlineDate && phase !== "finalized" && (
        <div style={{ fontSize: 13, color: COLORS.textDim, marginBottom: 12 }}>
          Next deadline: {deadlineDate.toLocaleString()}
        </div>
      )}
      {phase === "triggered" && (
        hasVoted ? (
          <div style={{ fontSize: 13, color: COLORS.green }}>You've voted to cancel. Waiting on other guardians.</div>
        ) : (
          <Button variant="danger" onClick={voteCancel} disabled={isPending}>
            {isPending ? "Confirming…" : "Vote to cancel trigger"}
          </Button>
        )
      )}
      {phase !== "triggered" && (
        <div style={{ fontSize: 12, color: COLORS.textDim }}>Nothing to do — vault isn't in a triggered state.</div>
      )}
    </div>
  );
}

export default function GuardianView() {
  const { vaults, isLoading } = useMyGuardianVaults();

  if (isLoading) {
    return <div style={{ textAlign: "center", color: COLORS.textDim }}>Checking guardian assignments…</div>;
  }
  if (vaults.length === 0) {
    return (
      <Panel>
        <div style={{ textAlign: "center", color: COLORS.textDim, fontSize: 14 }}>
          You're not listed as a guardian on any vault yet.
        </div>
      </Panel>
    );
  }

  return (
    <Panel>
      <div style={{ fontSize: 13, color: COLORS.textDim, marginBottom: 16 }}>
        Vaults you're a guardian on ({vaults.length})
      </div>
      {vaults.map((v) => <GuardianVaultCard key={v} vaultAddress={v} />)}
    </Panel>
  );
}
