import React from 'react';
import { SECTIONS } from './Header';

const TITLES = Object.fromEntries(SECTIONS.flatMap((s) => s.tabs));

/** The teal top of an inner page. Its title is the menu's own name for the page, so the two cannot drift apart. */
export default function PageTop({ tab, lead, children }) {
  return (
    <section className="rec-band page-top">
      <div className="rec-wrap">
        <h1>{TITLES[tab]}</h1>
        <p>{lead}</p>
        {children}
      </div>
    </section>
  );
}

/** A long part of a page, folded until someone asks for it. */
export function More({ title, open, children }) {
  return <details className="more" open={open}><summary>{title}</summary><div>{children}</div></details>;
}

/** Raw engine data, folded, in a box that scrolls inside itself. */
export function Raw({ title, data }) {
  return <More title={title}><pre className="raw">{typeof data === 'string' ? data : JSON.stringify(data, null, 2)}</pre></More>;
}

/** NOT_CHECKED and ERROR as a person would write them. */
export const words = (s) => (s ? s[0].toUpperCase() + s.slice(1).toLowerCase().replace(/_/g, ' ') : '');
