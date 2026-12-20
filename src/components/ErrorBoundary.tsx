import React from 'react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: unknown): State {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'An unexpected display error occurred.';
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(error: unknown): void {
    console.error('Dwadie UI error boundary caught:', error);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleHome = () => {
    window.location.assign('/');
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#eef3fb] text-[#07193f] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#07193f] text-[#f5c418] font-display text-lg font-extrabold">
            !
          </div>
          <h1 className="font-display text-xl font-extrabold text-[#07193f]">
            Something interrupted this page
          </h1>
          <p className="text-xs leading-relaxed text-slate-600">
            Reloading usually clears temporary cache or browser extension conflicts.
          </p>
          {this.state.errorMessage && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 font-mono text-[11px] text-red-800 break-words text-left">
              {this.state.errorMessage}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="rounded-xl bg-[#07193f] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#102a63]"
            >
              Reload Page
            </button>
            <button
              type="button"
              onClick={this.handleHome}
              className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }
}
