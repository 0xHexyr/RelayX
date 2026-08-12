import React from "react";

export const COLORS = {
  bg: "#14181F",
  panel: "#1B212B",
  panelBorder: "#2A3241",
  brass: "#C9A96A",
  green: "#6FAE8A",
  amber: "#D9A448",
  red: "#C96A5A",
  text: "#EDE9E0",
  textDim: "#9AA1AD",
};

export function Pill({ color, children }) {
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 6,
      padding: "4px 12px", borderRadius: 999, fontSize: 12,
      letterSpacing: "0.04em", textTransform: "uppercase",
      color, border: `1px solid ${color}55`, background: `${color}14`,
    }}>
      <span style={{ width: 6, height: 6, borderRadius: 999, background: color }} />
      {children}
    </span>
  );
}

export function Button({ children, onClick, disabled, variant = "primary" }) {
  const styles = {
    primary: { background: COLORS.brass, color: "#1B212B", border: "none" },
    danger: { background: "transparent", color: COLORS.red, border: `1px solid ${COLORS.red}66` },
  };
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        ...styles[variant],
        padding: "12px 20px", borderRadius: 10, fontSize: 14, fontWeight: 600,
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.5 : 1, width: "100%", fontFamily: "inherit",
      }}
    >
      {children}
    </button>
  );
}

export function Panel({ children }) {
  return (
    <div style={{
      maxWidth: 480, margin: "0 auto", background: COLORS.panel,
      border: `1px solid ${COLORS.panelBorder}`, borderRadius: 20, padding: "28px 24px",
    }}>
      {children}
    </div>
  );
}

export function Input({ value, onChange, placeholder, style }) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      style={{
        background: COLORS.bg, border: `1px solid ${COLORS.panelBorder}`, borderRadius: 8,
        padding: "10px 12px", color: COLORS.text, fontSize: 13, fontFamily: "inherit",
        width: "100%", boxSizing: "border-box", ...style,
      }}
    />
  );
}
