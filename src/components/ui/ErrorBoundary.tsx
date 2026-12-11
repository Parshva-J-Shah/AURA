import React from 'react';
import { RotateCcw, ShieldAlert } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-bg text-text p-6">
          <div className="glass-luminous max-w-md w-full rounded-2xl p-6 space-y-4 text-center">
            <ShieldAlert className="w-10 h-10 text-emergency mx-auto" />
            <h1 className="font-display text-lg font-bold">Something went wrong</h1>
            <p className="text-xs text-muted">{this.state.message || 'An unexpected UI error occurred.'}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.href = '/command';
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-pulse text-black font-bold text-xs"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reset demo</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
