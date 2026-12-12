import React, { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  onReset?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Error caught by ErrorBoundary:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-neutral-950 p-6 text-white text-center">
          <div className="max-w-md rounded-2xl border border-red-500/30 bg-red-950/40 p-6 backdrop-blur shadow-2xl">
            <div className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-full bg-red-500/20 text-2xl text-red-400">
              ⚠️
            </div>
            <h2 className="text-xl font-bold text-white mb-2">Terjadi Kendala Tampilan</h2>
            <p className="text-sm text-neutral-300 mb-4 font-mono break-words">
              {this.state.error?.message || 'Gagal memuat komponen preview foto.'}
            </p>
            <button
              onClick={() => {
                this.setState({ hasError: false, error: null });
                if (this.props.onReset) {
                  this.props.onReset();
                } else {
                  window.location.reload();
                }
              }}
              className="rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white shadow hover:bg-sky-500 transition-all cursor-pointer"
            >
              Ulangi / Kembali ke Kamera
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
