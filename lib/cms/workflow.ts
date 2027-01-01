// CMS approval rules (REQ-CMS-001, T-066): who may move a page revision through draft, review, approval and
// publishing. Pure functions over a revision's details; storage and sign-in come later (T-063, T-064).
// Written for the charity platform's Website Module (decision W5) so it can move there unchanged: roles are the
// charity's own names (tenant data), never hard-coded job titles.
//
//   draft ──submit──► in_review ──approve──► approved ──publish──► published ──archive──► archived
//                         └──────return──► draft ◄──return── approved
//
// - Human-written revisions need one authorised approver, who may also be the author.
// - A revision with any AI-written text can't be submitted until every claim flag is resolved. It also needs
//   independent review (the approver must not be the person who asked for the AI text or who last edited it),
//   unless the charity's policy turns that off for ordinary pages (constitution §5, 2027-01-01).
// - Protected content (for example religious guidance) is approved only by its named reviewer role, and AI may
//   never draft or change it.
// - AI is never an actor: it can't submit, approve, publish, return or archive anything.

export type RevisionStatus = 'draft' | 'in_review' | 'approved' | 'published' | 'archived';
export type Action = 'submit' | 'return' | 'approve' | 'publish' | 'archive';

export type Actor = {
  readonly kind: 'human' | 'ai';
  /** Opaque user ID, never a name or email. */
  readonly id: string;
  readonly roles: readonly string[];
};

export type Revision = {
  readonly status: RevisionStatus;
  readonly lastEditedBy: string;
  /** Present when any of the revision's text was written by AI: the user who asked for it. */
  readonly aiRequestedBy?: string;
  /** False while the claims check has flags no person has resolved. Only matters for AI-assisted revisions. */
  readonly claimsResolved: boolean;
  /** The role that must approve protected content. */
  readonly protectedReviewer?: string;
};

/** A charity's own role names for each permission. */
export type Policy = {
  readonly editorRoles: readonly string[];
  readonly publisherRoles: readonly string[];
  /** True only if the charity lets a publisher approve AI text they asked for or last edited. Absent means no. */
  readonly aiSelfApproval?: boolean;
};

export type Decision = { readonly allowed: true } | { readonly allowed: false; readonly reason: string };

const ALLOWED: Decision = { allowed: true };
const deny = (reason: string): Decision => ({ allowed: false, reason });
const hasAny = (actor: Actor, roles: readonly string[]) => actor.roles.some((r) => roles.includes(r));

const FROM: Readonly<Record<Action, readonly RevisionStatus[]>> = {
  submit: ['draft'],
  return: ['in_review', 'approved'],
  approve: ['in_review'],
  publish: ['approved'],
  archive: ['published'],
};
export const NEXT_STATUS: Readonly<Record<Action, RevisionStatus>> = {
  submit: 'in_review',
  return: 'draft',
  approve: 'approved',
  publish: 'published',
  archive: 'archived',
};

const DONE: Readonly<Record<Action, string>> = { submit: 'submitted', return: 'returned', approve: 'approved', publish: 'published', archive: 'archived' };

/** Checks the policy itself: each permission needs at least one role. */
export function checkPolicy(policy: Policy): string[] {
  const problems: string[] = [];
  if (!policy.editorRoles.length) problems.push('editorRoles must name at least one role');
  if (!policy.publisherRoles.length) problems.push('publisherRoles must name at least one role');
  return problems;
}

/** Whether `actor` may take `action` on `revision` under `policy`. Deny by default, with a reason a person can act on. */
export function decide(action: Action, revision: Revision, actor: Actor, policy: Policy): Decision {
  if (checkPolicy(policy).length) return deny('the publishing policy is incomplete');
  if (actor.kind !== 'human') return deny('only a person can do this; AI can only write drafts');
  if (!FROM[action].includes(revision.status)) return deny(`a revision that is ${revision.status.replace('_', ' ')} can't be ${DONE[action]}`);

  const aiAssisted = revision.aiRequestedBy !== undefined;
  switch (action) {
    case 'submit':
      if (!hasAny(actor, policy.editorRoles) && !hasAny(actor, policy.publisherRoles)) return deny('you need an editor or publisher role');
      if (aiAssisted && !revision.claimsResolved) return deny('resolve every flagged figure, quote or name in the AI-written text first');
      return ALLOWED;
    case 'approve':
      if (revision.protectedReviewer !== undefined) {
        if (!actor.roles.includes(revision.protectedReviewer)) return deny(`protected content needs the ${revision.protectedReviewer} role`);
      } else if (!hasAny(actor, policy.publisherRoles)) return deny('you need a publisher role');
      // Protected content keeps independent review whatever the policy says.
      if (aiAssisted && !(policy.aiSelfApproval === true && revision.protectedReviewer === undefined) && (actor.id === revision.aiRequestedBy || actor.id === revision.lastEditedBy)) {
        return deny('AI-assisted text needs review by someone who did not request or last edit it');
      }
      return ALLOWED;
    case 'return':
    case 'publish':
    case 'archive':
      return hasAny(actor, policy.publisherRoles) ? ALLOWED : deny('you need a publisher role');
  }
}

/** AI may draft or change a page only when it is not protected. */
export const aiMayEdit = (revision: Pick<Revision, 'protectedReviewer'>): boolean => revision.protectedReviewer === undefined;
