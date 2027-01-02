/* eslint-disable @next/next/no-html-link-for-pages -- each tool starts with a full page load, as in StaffNav. */
'use client';
// T-136: who is signed in, and the tools that are set up.
import { useEffect, useState } from 'react';
import { call, type Reply } from './client';

type Me = { email: string; pageMaker: boolean };

export default function StaffHome() {
  const [me, setMe] = useState<Reply<Me> | null>(null);
  useEffect(() => {
    void call<Me>('me').then(setMe);
  }, []);

  if (!me) return <p role="status">Loading…</p>;
  return (
    <>
      <h1>Staff home</h1>
      {!me.ok ? (
        <>
          <p role="alert">{me.error}</p>
          <p>
            <a href="/staff/" className="button">
              Try again
            </a>
          </p>
        </>
      ) : (
        <>
          <p>
            You’re signed in as <strong>{me.email}</strong>.
          </p>
          <ul className="staff-list">
            <li>
              <span>
                <strong>Google ads</strong>
                <br />
                Write ads, send them for approval and upload them
              </span>
              <a href="/staff/ads/" className="button">
                Open <span className="visually-hidden">Google ads</span>
              </a>
            </li>
            <li>
              <span>
                <strong>Website pages</strong>
                <br />
                {me.pageMaker ? 'Make and publish ordinary pages' : 'Not set up yet'}
              </span>
              {me.pageMaker && (
                <a href="/staff/pages/" className="button">
                  Open <span className="visually-hidden">Website pages</span>
                </a>
              )}
            </li>
          </ul>
        </>
      )}
    </>
  );
}
