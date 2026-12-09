// Theme, hash router and error boundary (architecture.md 10.1).
import { Component, useEffect, useState, type ReactNode } from 'react';
import { Alert, Button, CssBaseline, Typography } from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import { theme } from './theme.ts';
import { AppContext } from './hooks.ts';
import { Feedback } from './FeedbackHost.tsx';
import type { App as AppObject } from './app.ts';
import { Home } from './screens/Home.tsx';
import { Capture } from './screens/Capture.tsx';
import { Review } from './screens/Review.tsx';
import { Saved } from './screens/Saved.tsx';
import { Settings } from './screens/Settings.tsx';

function screenFor(hash: string): ReactNode {
  const review = /^#\/review\/([\w-]+)$/.exec(hash);
  if (review) return <Review id={review[1]} />;
  if (hash === '#/capture') return <Capture />;
  if (hash === '#/saved') return <Saved />;
  if (hash === '#/settings') return <Settings />;
  return <Home />;
}

/**
 * The route only changes on a hashchange or an explicit rerender, so that
 * history.replaceState (used by "Save as copy") does not rebuild the screen.
 */
function Router({ app }: { app: AppObject }) {
  const [route, setRoute] = useState({ hash: location.hash, visit: 0 });
  useEffect(() => {
    const go = () => setRoute((r) => ({ hash: location.hash, visit: r.visit + 1 }));
    window.addEventListener('hashchange', go);
    const off = app.subscribeRerender(go);
    return () => { window.removeEventListener('hashchange', go); off(); };
  }, [app]);
  useEffect(() => {
    window.scrollTo(0, 0);
    document.getElementById('app')?.focus({ preventScroll: true });
  }, [route.visit]);
  return <ErrorBoundary key={route.visit}>{screenFor(route.hash)}</ErrorBoundary>;
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <Alert severity="warning">
        <p>{`Something went wrong: ${this.state.error.message}`}</p>
        <Button variant="outlined" color="inherit" href="#/">Home</Button>
      </Alert>
    );
  }
}

export function Root({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline enableColorScheme />
      {children}
    </ThemeProvider>
  );
}

export function App({ app }: { app: AppObject }) {
  return (
    <Root>
      <AppContext.Provider value={app}>
        <Router app={app} />
        <Feedback />
      </AppContext.Provider>
    </Root>
  );
}

export function StorageUnavailable({ message }: { message: string }) {
  return (
    <Root>
      <Alert severity="warning">
        <Typography variant="h1">Storage unavailable</Typography>
        <p>This app saves receipts in your browser, but the browser would not open its storage. Private browsing modes often block it. Try a normal window.</p>
        <p>{message}</p>
      </Alert>
    </Root>
  );
}
