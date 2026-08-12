import React from "react";
import { useAccount, useConnect, useDisconnect } from "wagmi";
import { injected } from "wagmi/connectors";
import { formatEther } from "viem";
import {
  useMyVault,
  useVaultStatus,
  useCheckIn,
  useVoteCancel,
  useClaimableAmount,
  useClaim,
  useFxrpUsdEstimate,
} from "./lib/useVault";
import { factoryAddress } from "./lib/config";
import { COLORS, Pill, Button, Panel } from "./ui";
import SetupWizard from "./SetupWizard";
import GuardianView from "./GuardianView";

const STATE_META = {
  active: { label: "Protected", color: COLORS.green },
  warning: { label: "Warning period", color: COLORS.amber },
  triggered: { label: "Inheritance initiated", color: COLORS.red },
  finalized: { label: "Finalized", color: COLORS.red },
};

function ConnectBar() {
  const { address, isConnected } = useAccount();
  const { connect } = useConnect();
  const { disconnect } = useDisconnect();

  if (!factoryAddress) {
    return (
      <div style={{ textAlign: "center", marginBottom: 24, color: COLORS.red, fontSize: 13 }}>
        VITE_FACTORY_ADDRESS is not set — see CONFIG_MAP.md.
      </div>
    );
  }
  if (!isConnected) {
    return (
      <div style={{ textAlign: "center", marginBottom: 24 }}>
        <button onClick={() => connect({ connector: injected() })} style={connectBtn}>Connect wallet</button>
      </div>
    );
  }
  return (
    <div style={{ textAlign: "center", marginBottom: 24, fontSize: 13, color: COLORS.textDim }}>
      Connected: {address.slice(0, 6)}...{address.slice(-4)}{" "}
      <button onClick={() => disconnect()} style={{ background: "none", border: "none", color: COLORS.brass, cursor: "pointer", fontSize: 13 }}>
        (disconnect)
      </button>
    </div>
  );
}

function OwnerDashboard() {
  const { vaultAddress, isLoading: lookingUp } = useMyVault();
  const { phase, nextDeadline, totalDeposited, isLoading } = useVaultStatus(vaultAddress);
  const { checkIn, isPending: checkInPending } = useCheckIn(vaultAddress);
  const { voteCancel, isPending: cancelPending } = useVoteCancel(vaultAddress);
  const { data: usdCents } = useFxrpUsdEstimate(totalDeposited);

  if (lookingUp) return <div style={{ textAlign: "center", color: COLORS.textDim }}>Looking up your vault…</div>;
  if (!vaultAddress) {
    return (
      <Panel>
        <div style={{ textAlign: "center", color: COLORS.textDim, fontSize: 14 }}>
          You don't have a vault yet. Go to the <b>Setup</b> tab to create one.
        </div>
      </Panel>
    );
  }
  if (isLoading || !phase) {
    return <div style={{ textAlign: "center", color: COLORS.textDim }}>Loading vault state…</div>;
  }

  const meta = STATE_META[phase];
  const deadlineDate = nextDeadline ? new Date(Number(nextDeadline) * 1000) : null;

  return (
    <div style={{ maxWidth: 480, margin: "0 auto" }}>
      <div style={{ textAlign: "center", marginBottom: 20 }}>
        <Pill color={meta.color}>{meta.label}</Pill>
      </div>
      <Panel>
        {deadlineDate && (
          <div style={{ textAlign: "center", color: COLORS.textDim, fontSize: 14, marginBottom: 20 }}>
            {phase === "active" && <>You're protected until <span style={{ color: COLORS.text }}>{deadlineDate.toLocaleDateString()}</span>.</>}
            {phase === "warning" && <>Respond by <span style={{ color: COLORS.text }}>{deadlineDate.toLocaleDateString()}</span> or the vault will trigger.</>}
            {phase === "triggered" && <>Distribution unlocks <span style={{ color: COLORS.text }}>{deadlineDate.toLocaleDateString()}</span> unless a guardian cancels.</>}
          </div>
        )}
        {totalDeposited !== undefined && (
          <div style={{ textAlign: "center", marginBottom: 20 }}>
            <div style={{ fontFamily: "Georgia, serif", fontSize: 28, color: COLORS.brass }}>
              {Number(formatEther(totalDeposited)).toLocaleString()} FXRP
            </div>
            {usdCents !== undefined && (
              <div style={{ fontSize: 13, color: COLORS.textDim }}>≈ ${(Number(usdCents) / 100).toLocaleString()}</div>
            )}
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {(phase === "active" || phase === "warning") && (
            <Button onClick={checkIn} disabled={checkInPending}>
              {checkInPending ? "Confirming…" : phase === "active" ? "Extend protection" : "I'm still here"}
            </Button>
          )}
          {phase === "triggered" && (
            <Button variant="danger" onClick={voteCancel} disabled={cancelPending}>
              {cancelPending ? "Confirming…" : "Vote to cancel (guardian only)"}
            </Button>
          )}
        </div>
      </Panel>
    </div>
  );
}

function ClaimView() {
  const { address, isConnected } = useAccount();
  // Beneficiary claim needs to find the vault they were named on — for MVP
  // this asks for the vault address directly since a beneficiary may not be
  // findable via useMyVault (they don't own a vault, they're named in one).
  const [vaultInput, setVaultInput] = React.useState("");
  const { data: claimable } = useClaimableAmount(vaultInput || undefined, address);
  const { claim, isPending } = useClaim(vaultInput || undefined);

  if (!isConnected) {
    return <div style={{ textAlign: "center", color: COLORS.textDim }}>Connect the wallet named as a beneficiary to check your claim.</div>;
  }

  const amount = claimable ? Number(formatEther(claimable)) : 0;

  return (
    <Panel>
      <div style={{ fontSize: 12, color: COLORS.textDim, marginBottom: 6 }}>Vault address (from whoever invited you)</div>
      <input
        value={vaultInput}
        onChange={(e) => setVaultInput(e.target.value)}
        placeholder="0x..."
        style={{ width: "100%", boxSizing: "border-box", background: COLORS.bg, border: `1px solid ${COLORS.panelBorder}`, borderRadius: 8, padding: "10px 12px", color: COLORS.text, fontSize: 13, marginBottom: 20, fontFamily: "monospace" }}
      />
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 13, color: COLORS.textDim, marginBottom: 8 }}>Claimable</div>
        <div style={{ fontFamily: "Georgia, serif", fontSize: 36, color: COLORS.brass, marginBottom: 24 }}>
          {amount.toLocaleString()} FXRP
        </div>
        <Button onClick={claim} disabled={isPending || amount === 0 || !vaultInput}>
          {isPending ? "Confirming…" : amount === 0 ? "Nothing to claim yet" : "Claim"}
        </Button>
      </div>
    </Panel>
  );
}

const tabs = [
  { id: "owner", label: "My vault" },
  { id: "setup", label: "Setup" },
  { id: "guardian", label: "Guardian" },
  { id: "claim", label: "Claim" },
];

export default function App() {
  const [tab, setTab] = React.useState("owner");
  return (
    <div style={{ background: COLORS.bg, minHeight: "100vh", padding: "48px 20px", fontFamily: "'Helvetica Neue', Arial, sans-serif", color: COLORS.text }}>
      <ConnectBar />
      <div style={{ display: "flex", justifyContent: "center", gap: 8, marginBottom: 32, flexWrap: "wrap" }}>
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              background: tab === t.id ? COLORS.brass : "transparent",
              color: tab === t.id ? COLORS.bg : COLORS.textDim,
              border: `1px solid ${COLORS.panelBorder}`, padding: "8px 16px",
              borderRadius: 999, fontSize: 13, cursor: "pointer", fontFamily: "inherit",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "owner" && <OwnerDashboard />}
      {tab === "setup" && <SetupWizard />}
      {tab === "guardian" && <GuardianView />}
      {tab === "claim" && <ClaimView />}
    </div>
  );
}

const connectBtn = {
  background: COLORS.brass, color: "#1B212B", border: "none",
  padding: "12px 20px", borderRadius: 10, fontSize: 14, fontWeight: 600,
  cursor: "pointer", fontFamily: "inherit",
};
