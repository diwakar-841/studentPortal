import { Component } from "react";

export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("The screen crashed:", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div role="alert">
        <h1>Something went wrong</h1>
        <p>This screen hit an unexpected problem. Your data is safe.</p>
        {import.meta.env.DEV && <pre>{String(this.state.error?.stack ?? this.state.error)}</pre>}
        <button onClick={() => window.location.assign("/")}>Go to the start page</button>
      </div>
    );
  }
}
