import React from 'react';

/**
 * Keeps one broken screen from blanking the whole site.
 *
 * Two buttons used to crash every pixel to white, because an error anywhere in
 * a React tree unmounts the whole tree unless something catches it. This shows
 * what failed and leaves the rest of the site usable.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Screen failed:', error, info);
  }

  componentDidUpdate(prevProps) {
    // A new screen gets a clean slate.
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div
        role="alert"
        style={{
          margin: '32px auto',
          maxWidth: '680px',
          background: 'var(--surface-white, #FFF)',
          border: '1px solid var(--border-medium, #E2E8F0)',
          borderLeft: '5px solid var(--rose, #E11D48)',
          borderRadius: '8px',
          padding: '24px',
          fontFamily: 'var(--font-sans, system-ui)'
        }}
      >
        <h2 style={{ margin: '0 0 8px', fontSize: '18px', color: 'var(--ink-primary, #0F172A)' }}>
          This screen could not be drawn
        </h2>
        <p style={{ margin: '0 0 12px', fontSize: '13.5px', lineHeight: 1.5, color: 'var(--ink-secondary, #475569)' }}>
          Something went wrong while showing this part of the prototype. The rest of the site still
          works: pick another screen from the menu, or reload the page.
        </p>
        <pre style={{
          margin: 0,
          padding: '10px 12px',
          background: 'var(--surface-recessed, #F8FAFC)',
          border: '1px solid var(--border-hairline, #E2E8F0)',
          borderRadius: '6px',
          fontSize: '11.5px',
          color: 'var(--ink-muted, #64748B)',
          whiteSpace: 'pre-wrap',
          overflowX: 'auto'
        }}>
          {String(this.state.error?.message || this.state.error)}
        </pre>
      </div>
    );
  }
}
