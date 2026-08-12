import React from "react";

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error("Vault UI crashed:", error, info);
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ background: "#14181F", color: "#EDE9E0", minHeight: "100vh", padding: 40, fontFamily: "monospace" }}>
          <h2 style={{ color: "#C96A5A" }}>Something broke</h2>
          <p>Check .env.local is set up (VITE_VAULT_ADDRESS), then check the browser console for details:</p>
          <pre style={{ whiteSpace: "pre-wrap", background: "#1B212B", padding: 16, borderRadius: 8 }}>
            {String(this.state.error?.stack || this.state.error)}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}
