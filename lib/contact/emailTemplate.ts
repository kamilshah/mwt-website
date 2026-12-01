// Internal notification email for contact form messages. Every visitor-supplied value is
// HTML-escaped. No remote images or links to third parties. No imports, so Node can run it in tests.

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
<body style="margin:0;padding:0;background:#f0fdf4;font-family:system-ui,sans-serif;color:#1f2937;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f0fdf4;padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden;">
        <tr><td style="background:#14532d;color:#ffffff;padding:16px 24px;font-size:20px;font-weight:700;">Mercy Welfare Trust: website enquiry</td></tr>
        <tr><td style="padding:24px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${rows
  .map(
    ([label, value]) =>
      `            <tr><td style="padding:4px 12px 4px 0;font-weight:700;color:#14532d;width:90px;vertical-align:top;">${label}</td><td style="padding:4px 0;">${escapeHtml(value)}</td></tr>`,
  )
  .join('\n')}
          </table>
          <h2 style="font-size:16px;color:#15803d;margin:24px 0 8px;">Message</h2>
          <div style="padding:12px 16px;border-left:4px solid #15803d;background:#f0fdf4;">${messageHtml}</div>
        </td></tr>
        <tr><td style="padding:16px 24px;font-size:12px;color:#4b5563;border-top:1px solid #f0fdf4;">Sent from the contact form on https://mercywelfaretrust.com. Reply directly to this email to answer the visitor. Mercy Welfare Trust, UK Registered Charity No. 1147907.</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const text = [
    'Mercy Welfare Trust: website enquiry',
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    'Message:',
    c.message.trim(),
    '',
    'Sent from the contact form on https://mercywelfaretrust.com. Mercy Welfare Trust, UK Registered Charity No. 1147907.',
  ].join('\n');

  return { html, text };
}
