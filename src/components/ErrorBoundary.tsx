import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

/** Keeps a crash in one page from blanking the whole window (sidebar and core keep working). */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="space-y-2 rounded-md border border-destructive/50 p-4 text-sm">
        <p className="font-medium text-destructive">This page crashed.</p>
        <pre className="text-xs whitespace-pre-wrap text-muted-foreground">{this.state.error.message}</pre>
        <Button size="sm" variant="outline" onClick={() => this.setState({ error: undefined })}>
          Try again
        </Button>
      </div>
    );
  }
}
