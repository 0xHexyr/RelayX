import React, { useState } from "react";
import { useAccount } from "wagmi";
import { parseEther } from "viem";
import { useCreateVault, useMyVault, useSetBeneficiaries, useApprove, useDeposit } from "./lib/useVault";
import { fxrpAddress } from "./lib/config";
import { COLORS, Button, Panel, Input } from "./ui";

const DAY = 24 * 60 * 60;

export default function SetupWizard() {
  const { address } = useAccount();
  const { vaultAddress, isLoading: lookingUpVault } = useMyVault();
  const { createVault, isPending: creating, error: createError } = useCreateVault();
  const { setBeneficiaries, isPending: settingBeneficiaries } = useSetBeneficiaries(vaultAddress);
  const { approve, isPending: approving } = useApprove();
  const { deposit, isPending: depositing } = useDeposit(vaultAddress);

  const [inactivityDays, setInactivityDays] = useState(90);
  const [warningDays, setWarningDays] = useState(14);
  const [graceDays, setGraceDays] = useState(14);
  const [guardians, setGuardians] = useState([""]);
  const [threshold, setThreshold] = useState(1);
  const [beneficiaries, setBens] = useState([{ address: "", pct: 100 }]);
  const [depositAmount, setDepositAmount] = useState("");

  const totalPct = beneficiaries.reduce((s, b) => s + Number(b.pct || 0), 0);

  if (lookingUpVault) {
    return <div style={{ textAlign: "center", color: COLORS.textDim }}>Checking for an existing vault…</div>;
  }

  if (vaultAddress) {
    // Already has a vault — this screen is for beneficiary config + funding,
    // creation itself only happens once (the contract's one-vault-per-owner
    // rule in VaultFactory would revert a second createVault call anyway).
    return (
      <Panel>
        <div style={{ fontSize: 13, color: COLORS.textDim, marginBottom: 16 }}>
          Your vault: <span style={{ color: COLORS.brass, fontFamily: "monospace" }}>{vaultAddress}</span>
        </div>

        <div style={{ fontSize: 13, color: COLORS.textDim, marginBottom: 8, marginTop: 20 }}>Beneficiaries (must total 100%)</div>
        {beneficiaries.map((b, i) => (
          <div key={i} style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            <Input placeholder="0xAddress" value={b.address} onChange={(v) => updateBen(i, "address", v)} style={{ flex: 3 }} />
            <Input placeholder="%" value={b.pct} onChange={(v) => updateBen(i, "pct", v)} style={{ flex: 1 }} />
          </div>
        ))}
        <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          <button onClick={() => setBens([...beneficiaries, { address: "", pct: 0 }])} style={smallBtn}>+ Add beneficiary</button>
          <span style={{ fontSize: 12, color: totalPct === 100 ? COLORS.green : COLORS.red, alignSelf: "center" }}>{totalPct}%</span>
        </div>
        <Button
          disabled={totalPct !== 100 || settingBeneficiaries}
          onClick={() => setBeneficiaries(beneficiaries.map((b) => [b.address, Math.round(Number(b.pct) * 100)]))}
        >
          {settingBeneficiaries ? "Confirming…" : "Save beneficiaries"}
        </Button>

        <div style={{ fontSize: 13, color: COLORS.textDim, margin: "24px 0 8px" }}>Deposit FXRP</div>
        <div style={{ display: "flex", gap: 8 }}>
          <Input placeholder="Amount" value={depositAmount} onChange={setDepositAmount} style={{ flex: 1 }} />
          <button
            disabled={!depositAmount || approving}
            onClick={() => fxrpAddress && approve(fxrpAddress, vaultAddress, parseEther(depositAmount || "0"))}
            style={smallBtn}
          >
            {approving ? "Approving…" : "1. Approve"}
          </button>
          <button
            disabled={!depositAmount || depositing}
            onClick={() => deposit(parseEther(depositAmount || "0"))}
            style={smallBtn}
          >
            {depositing ? "Depositing…" : "2. Deposit"}
          </button>
        </div>
        {!fxrpAddress && (
          <div style={{ fontSize: 12, color: COLORS.textDim, marginTop: 8 }}>
            VITE_FXRP_ADDRESS isn't set — get it from the Coston2 faucet and add it to .env.local.
          </div>
        )}
      </Panel>
    );
  }

  function updateBen(i, field, value) {
    const next = [...beneficiaries];
    next[i] = { ...next[i], [field]: value };
    setBens(next);
  }
  function updateGuardian(i, value) {
    const next = [...guardians];
    next[i] = value;
    setGuardians(next);
  }

  return (
    <Panel>
      <div style={{ fontSize: 13, color: COLORS.textDim, marginBottom: 16 }}>
        Create your vault. Connected wallet ({address ? `${address.slice(0, 6)}...${address.slice(-4)}` : "none"}) becomes the owner.
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 16 }}>
        <LabeledInput label="Inactivity (days)" value={inactivityDays} onChange={setInactivityDays} />
        <LabeledInput label="Warning (days)" value={warningDays} onChange={setWarningDays} />
        <LabeledInput label="Grace (days)" value={graceDays} onChange={setGraceDays} />
      </div>

      <div style={{ fontSize: 13, color: COLORS.textDim, marginBottom: 8 }}>Guardians</div>
      {guardians.map((g, i) => (
        <Input key={i} placeholder="0xGuardianAddress" value={g} onChange={(v) => updateGuardian(i, v)} style={{ marginBottom: 8 }} />
      ))}
      <div style={{ display: "flex", gap: 8, marginBottom: 16, alignItems: "center" }}>
        <button onClick={() => setGuardians([...guardians, ""])} style={smallBtn}>+ Add guardian</button>
        <span style={{ fontSize: 12, color: COLORS.textDim }}>Threshold:</span>
        <Input value={threshold} onChange={(v) => setThreshold(Number(v) || 1)} style={{ width: 50 }} />
      </div>

      {createError && (
        <div style={{ fontSize: 12, color: COLORS.red, marginBottom: 12 }}>{createError.shortMessage || createError.message}</div>
      )}

      <Button
        disabled={creating || !fxrpAddress || guardians.some((g) => !g)}
        onClick={() =>
          createVault({
            asset: fxrpAddress,
            inactivityPeriod: BigInt(inactivityDays * DAY),
            warningPeriod: BigInt(warningDays * DAY),
            gracePeriod: BigInt(graceDays * DAY),
            guardians,
            guardianThreshold: BigInt(threshold),
          })
        }
      >
        {creating ? "Confirming…" : "Create vault"}
      </Button>
      {!fxrpAddress && (
        <div style={{ fontSize: 12, color: COLORS.textDim, marginTop: 8 }}>
          Set VITE_FXRP_ADDRESS in .env.local before creating a vault.
        </div>
      )}
    </Panel>
  );
}

function LabeledInput({ label, value, onChange }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: COLORS.textDim, marginBottom: 4 }}>{label}</div>
      <Input value={value} onChange={(v) => onChange(Number(v) || 0)} />
    </div>
  );
}

const smallBtn = {
  background: "transparent",
  border: `1px solid ${COLORS.panelBorder}`,
  color: COLORS.text,
  fontSize: 12,
  padding: "8px 12px",
  borderRadius: 8,
  cursor: "pointer",
  fontFamily: "inherit",
};
