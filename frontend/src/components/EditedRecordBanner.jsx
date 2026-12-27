import { useState } from 'react';
import { FlaskConical, RotateCcw, Loader2 } from 'lucide-react';
import { api } from '../api';
import { setRecordEdited, useRecordEdited } from '../editedRecord';

/**
 * Shown on every screen once the what-if panel has changed the records, so a
 * visitor is never looking at an edited record without knowing it, and can
 * put the originals back from wherever they are.
 */
export default function EditedRecordBanner() {
  const edited = useRecordEdited();
  const [busy, setBusy] = useState(false);

  if (!edited) return null;

  const reset = async () => {
    setBusy(true);
    try {
      await api.resetBundle();
      setRecordEdited(false);
      window.location.reload();
    } catch {
      setBusy(false);
    }
  };

  return (
    <div
      role="status"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        flexWrap: 'wrap',
        padding: '8px 16px',
        background: 'var(--amber-light)',
        color: 'var(--ink-primary)',
        borderBottom: '1px solid var(--border-hairline)',
        fontSize: '12.5px',
      }}
    >
      <FlaskConical size={14} style={{ color: 'var(--amber)', flexShrink: 0 }} aria-hidden />
      <span style={{ flex: '1 1 260px', minWidth: 0 }}>
        You have changed this patient&rsquo;s records. Every screen is now computed from your version, not the
        original.
      </span>
      <button
        type="button"
        onClick={reset}
        disabled={busy}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '5px 11px',
          borderRadius: '6px',
          border: '1px solid var(--border-hairline)',
          background: 'var(--surface-base)',
          color: 'var(--ink-primary)',
          fontSize: '12px',
          fontWeight: 600,
          cursor: busy ? 'default' : 'pointer',
        }}
      >
        {busy ? <Loader2 size={13} className="hg-spin" aria-hidden /> : <RotateCcw size={13} aria-hidden />}
        Put the records back
      </button>
    </div>
  );
}
