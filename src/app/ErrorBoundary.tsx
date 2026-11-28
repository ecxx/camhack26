import { Component, type ErrorInfo, type ReactNode } from "react";

export interface ErrorBoundaryProps {
  children: ReactNode;
  /** Shown instead of the default box. Use null to hide the failed part. */
  fallback?: ReactNode;
  /** The boundary resets when this value changes (for example the route path). */
  resetKey?: string;
}

interface State {
  error: Error | null;
  resetKey?: string;
}

/** Shows a friendly box instead of a white screen when a child throws while it renders. */
export default class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  State
> {
  state: State = { error: null, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  static getDerivedStateFromProps(
    props: ErrorBoundaryProps,
    state: State,
  ): Partial<State> | null {
    if (props.resetKey !== state.resetKey)
      return { error: null, resetKey: props.resetKey };
    return null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("ErrorBoundary caught", error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <div
        role="alert"
        className="m-4 space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
      >
        <p className="font-semibold">🕊 The pigeons dropped something.</p>
        <p className="break-words text-xs opacity-80">{error.message}</p>
        <button
          type="button"
          className="rounded border border-amber-400 px-3 py-1"
          onClick={() => this.setState({ error: null })}
        >
          Try again
        </button>
      </div>
    );
  }
}
