// T-085 (#142): the notification interface (constitution decision B5). Callers send a rendered message through a
// NotificationSender and get back one of three outcomes: sent, failed (with a fixed category) or uncertain. They
// never see Gmail API details, and they own their retry and idempotency policy (the donation workflow, T-086).
//
// The one adapter wraps the existing Gmail integration (lib/contact/gmail.ts): the charity's own Google Workspace
// mailbox, with a send-only OAuth token held as Cloudflare secrets of that environment. The sender address comes
// from that environment's configuration, never from the caller or a central platform sender, so each charity and
// each environment (preview, trial, production) sends only as its own mailbox. No new provider or credential.
//
// Never logs and never puts a message's content, recipient or an error text from Google in its result: a
// diagnostic is a fixed stage and an HTTP status at most. Relative imports only (Node tests, Pages Functions).

import { type GmailEnv, type GmailFetch, GMAIL_SEND_URL, GmailError, gmailConfigured, sendWithGmail } from '../contact/gmail.ts';

/** A rendered message. The sender identity is not part of it: the adapter's configuration decides it. */
export type NotificationMessage = {
  to: string;
  replyTo: string;
  subject: string;
  html: string;
  text: string;
  /** Optional stable reference (letters, digits, hyphens), e.g. `${workRef}-receipt`. Never personal data. */
  reference?: string;
};

/** The same fixed categories as the donation workflow's FailureCategory (lib/donation/workflow.ts). */
export type SendFailure = 'timeout' | 'unavailable' | 'rejected' | 'invalid-response' | 'misconfigured';

/**
 * Where a send stopped, for status-code-only logging by callers. `config`: not set up, nothing sent.
 * `token` / `send`: Google answered with httpStatus. `network`: no answer (httpStatus null). `message`: the
 * message itself was refused before sending (for example an invalid address).
 */
export type SendDiagnostic = { stage: 'config' | 'token' | 'send' | 'network' | 'message'; httpStatus: number | null };

export type SendResult =
  /** Accepted by the provider. `id` is the provider's message id when it returned one. */
  | { status: 'sent'; id: string | null }
  /** Definitely not sent. */
  | { status: 'failed'; failure: SendFailure; diagnostic: SendDiagnostic }
  /** The request may have reached the provider (for example a timeout after it was sent): it may have been sent. */
  | { status: 'uncertain'; diagnostic: SendDiagnostic };

export interface NotificationSender {
  send(message: NotificationMessage): Promise<SendResult>;
}

export type GmailSenderOptions = {
  /** The charity's own mailbox for this environment (the refresh token's account or one of its verified aliases). */
  from: string | undefined;
  /** This environment's OAuth client and send-only refresh token. */
  env: GmailEnv;
  fetch: GmailFetch;
  /** Per-request time limit in ms. None by default (the contact form keeps its previous behaviour). */
  timeoutMs?: number;
};

class SendTimeout extends Error {
  constructor() {
    super('timeout');
    this.name = 'SendTimeout';
  }
}

/** Marks an error that came from the network call itself (rather than from building the message). */
class NetworkFailure extends Error {
  readonly timedOut: boolean;
  constructor(timedOut: boolean) {
    super('network');
    this.timedOut = timedOut;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number | undefined): Promise<T> {
  if (ms === undefined) return promise;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SendTimeout()), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function tokenFailure(status: number): SendFailure {
  if (status >= 200 && status < 300) return 'invalid-response'; // answered, but without an access token
  if (status === 408) return 'timeout';
  if (status === 429 || status >= 500) return 'unavailable';
  return 'misconfigured'; // 400 invalid_grant, 401 unauthorised client and the like: the setup needs fixing
}

function sendFailure(status: number): SendFailure {
  if (status === 401 || status === 403) return 'misconfigured';
  if (status === 408) return 'timeout';
  if (status === 429 || status >= 500) return 'unavailable';
  return 'rejected'; // 400 and other 4xx: Gmail refused this message
}

/** Maps any error from a Gmail send to a fixed outcome. Exported for tests. */
export function classifyGmailError(error: unknown, sendStarted: boolean): Exclude<SendResult, { status: 'sent' }> {
  if (error instanceof GmailError) {
    const diagnostic: SendDiagnostic = { stage: error.stage, httpStatus: error.status };
    return { status: 'failed', failure: error.stage === 'token' ? tokenFailure(error.status) : sendFailure(error.status), diagnostic };
  }
  if (error instanceof NetworkFailure) {
    const diagnostic: SendDiagnostic = { stage: 'network', httpStatus: null };
    // Once the send request has gone out, a timeout or dropped connection can't tell us whether Gmail sent it.
    if (sendStarted) return { status: 'uncertain', diagnostic };
    return { status: 'failed', failure: error.timedOut ? 'timeout' : 'unavailable', diagnostic };
  }
  return { status: 'failed', failure: 'rejected', diagnostic: { stage: 'message', httpStatus: null } };
}

/** The Gmail adapter: sends as the charity's configured mailbox. */
export function createGmailSender(options: GmailSenderOptions): NotificationSender {
  return {
    async send(message) {
      const from = options.from;
      if (!from || !gmailConfigured(options.env)) return { status: 'failed', failure: 'misconfigured', diagnostic: { stage: 'config', httpStatus: null } };
      let sendStarted = false;
      const tracked: GmailFetch = async (url, init) => {
        if (url === GMAIL_SEND_URL) sendStarted = true;
        try {
          return await withTimeout(options.fetch(url, init), options.timeoutMs);
        } catch (error) {
          throw new NetworkFailure(error instanceof SendTimeout);
        }
      };
      try {
        const { id } = await sendWithGmail({ ...message, from }, options.env, tracked);
        return { status: 'sent', id };
      } catch (error) {
        return classifyGmailError(error, sendStarted);
      }
    },
  };
}

/** The HTTP status of a failed or uncertain send, for "status codes only" logs; null when Google did not answer. */
export function diagnosticStatus(result: SendResult): number | null {
  if (result.status === 'sent') return null;
  const { stage, httpStatus } = result.diagnostic;
  return stage === 'token' || stage === 'send' ? httpStatus : null;
}
