// T-100 (#192): the alert history in Cloudflare D1. The tables are in integrations/cloudflare-d1/donation-alerts/.
// They hold no personal data (see the table file). A database error is replaced by a fixed one, because its text could
// name a table's contents. Relative imports only.

import type { AlertClaim, AlertHistory, AlertKey, Part } from './alertRouting.ts';

/** The part of Cloudflare's D1 API used here. */
export interface AlertDb {
  prepare(sql: string): AlertStatement;
}
export interface AlertStatement {
  bind(...values: (string | number | null)[]): AlertStatement;
  all<R>(): Promise<{ results: R[] }>;
  run(): Promise<unknown>;
}

export function d1AlertHistory(db: AlertDb): AlertHistory {
  const ask = async <R>(sql: string, ...values: (string | number)[]): Promise<R[]> => {
    try {
      return (await db.prepare(sql).bind(...values).all<R>()).results;
    } catch {
      throw new Error('alert history unavailable');
    }
  };
  return {
    sentSince: (mailbox, since) => ask<Omit<AlertKey, 'mailbox'>>('SELECT subject, step FROM donation_alerts WHERE mailbox = ? AND sent_at > ?', mailbox, since),

    // One statement, so two runs at once can't both claim the same alert.
    async claim(key, now, repeatEveryMs) {
      const rows = await ask(
        `INSERT INTO donation_alerts (subject, step, mailbox, sent_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (subject, step, mailbox) DO UPDATE SET previous_sent_at = sent_at, sent_at = excluded.sent_at
         WHERE excluded.sent_at - donation_alerts.sent_at >= ?
         RETURNING sent_at`,
        key.subject, key.step, key.mailbox, now, repeatEveryMs,
      );
      return rows.length === 1;
    },

    // Only this claim is undone: a later one has a different time.
    async release({ key, sentAt }: AlertClaim) {
      await ask(
        `UPDATE donation_alerts SET sent_at = COALESCE(previous_sent_at, 0), previous_sent_at = NULL
         WHERE subject = ? AND step = ? AND mailbox = ? AND sent_at = ?`,
        key.subject, key.step, key.mailbox, sentAt,
      );
    },

    async countFailures(failing) {
      const marks = failing.map(() => '?').join(', ');
      await ask(`DELETE FROM donation_part_failures${failing.length ? ` WHERE part NOT IN (${marks})` : ''}`, ...failing);
      const counts = new Map<Part, number>();
      for (const part of failing) {
        const [row] = await ask<{ failures: number }>(
          `INSERT INTO donation_part_failures (part, failures) VALUES (?, 1)
           ON CONFLICT (part) DO UPDATE SET failures = failures + 1 RETURNING failures`,
          part,
        );
        counts.set(part, row.failures);
      }
      return counts;
    },
  };
}
