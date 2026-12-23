import React from 'react';
import { WarningCircle, ArrowsClockwise } from '@phosphor-icons/react';
import { logAppError } from '../lib/firebase';
import { GlassPanel } from './glass/GlassUI';
import { GlassButton } from './glass/GlassButton';

interface State {
  hasError: boolean;
  errorMsg: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, errorMsg: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMsg: error?.message || 'Unexpected UI error' };
  }

  componentDidCatch(error: Error): void {
    void logAppError(error?.message || 'Render error', 'ErrorBoundary', window.location.pathname);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6">
          <GlassPanel strong className="max-w-md w-full p-8 text-center flex flex-col items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-rose-500/20 flex items-center justify-center text-rose-500">
              <WarningCircle size={34} weight="duotone" />
            </div>
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
              Something went sideways
            </h1>
            <p className="text-sm text-slate-600 dark:text-white/75">
              We logged an anonymous report so the team can fix it. Tap below to reload cleanly.
            </p>
            <GlassButton
              onClick={() => {
                this.setState({ hasError: false, errorMsg: '' });
                window.location.reload();
              }}
            >
              <ArrowsClockwise size={18} weight="bold" />
              Try again
            </GlassButton>
          </GlassPanel>
        </div>
      );
    }
    return this.props.children;
  }
}
