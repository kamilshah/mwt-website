// T-042: Gift Aid confirmation emails (HTML with a plain-text part).
//  - Donor confirmation: the declaration wording, the donor's details as entered, the date and reference,
//    how to cancel or update, and the retention period (specs/05-gift-aid.md §2, §5, §7).
//  - Internal notice to the Gift Aid mailbox: the same details, for the Treasurer's records.
// Both carry full details (decided 2026-12-01). Every donor value is HTML-escaped. No remote images or
// third-party links. Relative imports only, so Node can run it in tests.

import { escapeHtml, singleLine } from '../contact/emailTemplate.ts';
import { DECLARATION, DECLARATION_NOTES, DECLARATION_VERSION, RETENTION_NOTE } from './declaration.ts';
import type { GiftAidValues } from './validate.ts';

export const DONOR_SUBJECT = 'Your Gift Aid declaration to Mercy Welfare Trust';
export const internalSubject = (reference: string) => `Gift Aid declaration ${singleLine(reference)}`;

const SITE = 'https://mercywelfaretrust.com';
const CHARITY = 'Mercy Welfare Trust, UK Registered Charity No. 1147907.';

export type Declaration = { values: GiftAidValues; reference: string; date: Date };

/** "1 December 2026" in UK time. */
export function declarationDate(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' }).format(date);
}

export function detailRows({ values: v, reference, date }: Declaration): [string, string][] {
  return [
    ['Reference', reference],
    ['Date of declaration', declarationDate(date)],
    ['Name', [v.title, v.firstName, v.surname].filter(Boolean).join(' ')],
    ['House name or number', v.houseNameOrNumber],
    ['Street', v.street],
    ['Town or city', v.town],
    ['Postcode', v.postcode],
    ['Email', v.email],
  ].map(([label, value]) => [label, singleLine(value)]);
}

function layout(title: string, inner: string, footer: string): string {
  return `<!doctype html>
<html lang="en-GB">
<head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f0fdf4;font-family:system-ui,sans-serif;color:#1f2937;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f0fdf4;padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden;">
        <tr><td style="background:#14532d;color:#ffffff;padding:16px 24px;font-size:20px;font-weight:700;">${escapeHtml(title)}</td></tr>
        <tr><td style="padding:24px;">
${inner}
        </td></tr>
        <tr><td style="padding:16px 24px;font-size:12px;color:#4b5563;border-top:1px solid #f0fdf4;">${footer}</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function detailsTable(rows: [string, string][]): string {
  return [
    '          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">',
    ...rows.map(
      ([label, value]) =>
        `            <tr><td style="padding:4px 12px 4px 0;font-weight:700;color:#14532d;width:170px;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:4px 0;">${escapeHtml(value)}</td></tr>`,
    ),
    '          </table>',
  ].join('\n');
}

const declarationBlock = () =>
  `          <h2 style="font-size:16px;color:#15803d;margin:24px 0 8px;">Your declaration</h2>
          <div style="padding:12px 16px;border-left:4px solid #15803d;background:#f0fdf4;">${escapeHtml(DECLARATION)}</div>
          <p style="margin:16px 0 0;">${escapeHtml(DECLARATION_NOTES)}</p>
          <p style="margin:16px 0 0;">${escapeHtml(RETENTION_NOTE)} See our privacy policy: ${SITE}/privacy-policy/</p>`;

export function renderDonorConfirmation(d: Declaration): { html: string; text: string } {
  const rows = detailRows(d);
  const intro = 'Thank you. This email confirms the Gift Aid declaration you made on our website. Please check your details below.';
  const footer = `You made this declaration on ${SITE}. If you did not make it, please tell us by replying to this email. ${CHARITY}`;
  const html = layout(
    'Mercy Welfare Trust: your Gift Aid declaration',
    `          <p style="margin:0 0 16px;">${escapeHtml(intro)}</p>
${detailsTable(rows)}
${declarationBlock()}`,
    escapeHtml(footer),
  );
  const text = [
    'Mercy Welfare Trust: your Gift Aid declaration',
    '',
    intro,
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    'Your declaration:',
    DECLARATION,
    '',
    DECLARATION_NOTES,
    '',
    `${RETENTION_NOTE} See our privacy policy: ${SITE}/privacy-policy/`,
    '',
    footer,
  ].join('\n');
  return { html, text };
}

export function renderInternalNotice(d: Declaration): { html: string; text: string } {
  const rows: [string, string][] = [...detailRows(d), ['Declaration wording', DECLARATION_VERSION], ['Saved to the Gift Aid Sheet', 'Yes']];
  const intro = 'A Gift Aid declaration was made on the website. It is saved in the Gift Aid Sheet. This email contains personal data: keep it in this mailbox only.';
  const footer = `Sent from the Gift Aid form on ${SITE}. Reply to this email to contact the donor. ${CHARITY}`;
  const html = layout(
    'Gift Aid declaration received',
    `          <p style="margin:0 0 16px;">${escapeHtml(intro)}</p>
${detailsTable(rows)}
          <h2 style="font-size:16px;color:#15803d;margin:24px 0 8px;">Wording the donor agreed to</h2>
          <div style="padding:12px 16px;border-left:4px solid #15803d;background:#f0fdf4;">${escapeHtml(DECLARATION)}</div>`,
    escapeHtml(footer),
  );
  const text = [
    'Gift Aid declaration received',
    '',
    intro,
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    'Wording the donor agreed to:',
    DECLARATION,
    '',
    footer,
  ].join('\n');
  return { html, text };
}
