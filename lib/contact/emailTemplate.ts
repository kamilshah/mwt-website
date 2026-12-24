// Internal notification email for contact form messages. Every visitor-supplied value is
// HTML-escaped. No remote images or links to third parties. The charity's name, website, registration and
// colours come from content/charity.json through lib/notify/brand.ts (T-085), never from literals here.
// Relative imports only, so Node can run it in tests.

import { EMAIL_BRAND } from '../notify/brand.ts';

const B = EMAIL_BRAND;
const C = EMAIL_BRAND.colours;

export type ContactEmail = {
  title: string;
  name: string;
  email: string;
  subject: string;
  message: string;
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Strips CR/LF so a value can never add email headers. */
export function singleLine(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export function emailSubject(c: ContactEmail): string {
  return `Website enquiry: ${singleLine(c.subject)}`;
}

export function renderContactEmail(c: ContactEmail): { html: string; text: string } {
  const from = singleLine([c.title, c.name].filter(Boolean).join(' '));
  const rows: [string, string][] = [
    ['From', from],
    ['Email', singleLine(c.email)],
    ['Subject', singleLine(c.subject)],
  ];
  const messageHtml = escapeHtml(c.message.trim()).replace(/\r?\n/g, '<br>');

  const html = `<!doctype html>
<html lang="en-GB">
<head><meta charset="utf-8"><title>Website enquiry</title></head>
<body style="margin:0;padding:0;background:${C.surfaceTint};font-family:system-ui,sans-serif;color:${C.text};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.surfaceTint};padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:${C.surface};border-radius:8px;overflow:hidden;">
        <tr><td style="background:${C.primary};color:${C.onPrimary};padding:16px 24px;font-size:20px;font-weight:700;">${escapeHtml(B.name)}: website enquiry</td></tr>
        <tr><td style="padding:24px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${rows
  .map(
    ([label, value]) =>
      `            <tr><td style="padding:4px 12px 4px 0;font-weight:700;color:${C.primary};width:90px;vertical-align:top;">${label}</td><td style="padding:4px 0;">${escapeHtml(value)}</td></tr>`,
  )
  .join('\n')}
          </table>
          <h2 style="font-size:16px;color:${C.accent};margin:24px 0 8px;">Message</h2>
          <div style="padding:12px 16px;border-left:4px solid ${C.accent};background:${C.surfaceTint};">${messageHtml}</div>
        </td></tr>
        <tr><td style="padding:16px 24px;font-size:12px;color:${C.mutedText};border-top:1px solid ${C.surfaceTint};">${escapeHtml(`Sent from the contact form on ${B.url}. Reply directly to this email to answer the visitor. ${B.footerLine}`)}</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const text = [
    `${B.name}: website enquiry`,
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    'Message:',
    c.message.trim(),
    '',
    `Sent from the contact form on ${B.url}. ${B.footerLine}`,
  ].join('\n');

  return { html, text };
}

export const COPY_SUBJECT = `Your message to ${B.name}`;

/**
 * T-012 (REQ-CONTACT-002): copy of the visitor's own message, sent only when they ask for it.
 * Repeats only what they typed (escaped) and gives the public address for replies.
 */
export function renderCopyEmail(c: ContactEmail, publicEmail: string): { html: string; text: string } {
  const messageHtml = escapeHtml(c.message.trim()).replace(/\r?\n/g, '<br>');
  const subject = singleLine(c.subject);
  const contact = escapeHtml(singleLine(publicEmail));
  const thanks = `Thank you for contacting ${B.name}. This is a copy of the message you sent through our website.`;
  const copyFooter = `You asked for this copy on the contact form at ${B.url}. If you did not send this message, you can ignore this email. ${B.footerLine}`;
  const html = `<!doctype html>
<html lang="en-GB">
<head><meta charset="utf-8"><title>${COPY_SUBJECT}</title></head>
<body style="margin:0;padding:0;background:${C.surfaceTint};font-family:system-ui,sans-serif;color:${C.text};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.surfaceTint};padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:${C.surface};border-radius:8px;overflow:hidden;">
        <tr><td style="background:${C.primary};color:${C.onPrimary};padding:16px 24px;font-size:20px;font-weight:700;">${escapeHtml(B.name)}</td></tr>
        <tr><td style="padding:24px;">
          <p style="margin:0 0 16px;">${escapeHtml(thanks)}</p>
          <p style="margin:0 0 8px;"><strong style="color:${C.primary};">Subject:</strong> ${escapeHtml(subject)}</p>
          <div style="padding:12px 16px;border-left:4px solid ${C.accent};background:${C.surfaceTint};">${messageHtml}</div>
          <p style="margin:16px 0 0;">To add anything, reply to this email or write to <a href="mailto:${contact}" style="color:${C.primary};">${contact}</a>.</p>
        </td></tr>
        <tr><td style="padding:16px 24px;font-size:12px;color:${C.mutedText};border-top:1px solid ${C.surfaceTint};">${escapeHtml(copyFooter)}</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  const text = [
    thanks,
    '',
    `Subject: ${subject}`,
    '',
    c.message.trim(),
    '',
    `To add anything, reply to this email or write to ${singleLine(publicEmail)}.`,
    '',
    copyFooter,
  ].join('\n');
  return { html, text };
}
