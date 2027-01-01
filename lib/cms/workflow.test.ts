// CMS approval rules (REQ-CMS-001, T-066). Roles are made-up tenant role names, users are opaque IDs.
import { describe, expect, it } from 'vitest';
import { NEXT_STATUS, aiMayEdit, checkPolicy, decide, type Actor, type Revision } from './workflow.ts';

const policy = { editorRoles: ['editor'], publisherRoles: ['publisher'] };
const person = (id: string, ...roles: string[]): Actor => ({ kind: 'human', id, roles });
const editor = person('u-editor', 'editor');
const publisher = person('u-pub', 'publisher');
const otherPublisher = person('u-pub-2', 'publisher');
const reviewer = person('u-rev', 'faith-reviewer');
const ai: Actor = { kind: 'ai', id: 'model', roles: ['publisher', 'editor'] };
const rev = (patch: Partial<Revision> = {}): Revision => ({ status: 'draft', lastEditedBy: 'u-editor', claimsResolved: true, ...patch });
const allowed = (...args: Parameters<typeof decide>) => decide(...args).allowed;

describe('human-written revisions', () => {
  it('go draft → review → approved → published → archived with one authorised publisher', () => {
    expect(allowed('submit', rev(), editor, policy)).toBe(true);
    expect(allowed('approve', rev({ status: 'in_review' }), publisher, policy)).toBe(true);
    expect(allowed('publish', rev({ status: 'approved' }), publisher, policy)).toBe(true);
    expect(allowed('archive', rev({ status: 'published' }), publisher, policy)).toBe(true);
    expect(NEXT_STATUS).toEqual({ submit: 'in_review', return: 'draft', approve: 'approved', publish: 'published', archive: 'archived' });
  });

  it('let a publisher approve their own human-written revision', () => {
    expect(allowed('approve', rev({ status: 'in_review', lastEditedBy: 'u-pub' }), publisher, policy)).toBe(true);
  });

  it('refuse people without the role, and actions from the wrong status, with a reason', () => {
    expect(decide('approve', rev({ status: 'in_review' }), editor, policy)).toEqual({ allowed: false, reason: 'you need a publisher role' });
    expect(decide('publish', rev({ status: 'in_review' }), publisher, policy)).toEqual({ allowed: false, reason: "a revision that is in review can't be published" });
    expect(decide('submit', rev({ status: 'published' }), editor, policy)).toEqual({ allowed: false, reason: "a revision that is published can't be submitted" });
    expect(allowed('submit', rev(), person('u-x', 'viewer'), policy)).toBe(false);
    expect(allowed('return', rev({ status: 'approved' }), editor, policy)).toBe(false);
    expect(allowed('return', rev({ status: 'approved' }), publisher, policy)).toBe(true);
    expect(allowed('archive', rev({ status: 'published' }), editor, policy)).toBe(false);
  });
});

describe('AI-assisted revisions', () => {
  const aiRev = (patch: Partial<Revision> = {}) => rev({ aiRequestedBy: 'u-editor', ...patch });

  it('AI is never an actor, whatever roles it claims', () => {
    for (const action of ['submit', 'return', 'approve', 'publish', 'archive'] as const) {
      expect(decide(action, aiRev({ status: 'in_review' }), ai, policy)).toEqual({ allowed: false, reason: 'only a person can do this; AI can only write drafts' });
    }
  });

  it('cannot be submitted until every claim flag is resolved', () => {
    expect(allowed('submit', aiRev({ claimsResolved: false }), editor, policy)).toBe(false);
    expect(allowed('submit', aiRev(), editor, policy)).toBe(true);
    expect(allowed('submit', rev({ claimsResolved: false }), editor, policy)).toBe(true); // flags only apply to AI text
  });

  it('need independent review: not the person who asked for the AI text or last edited it', () => {
    const requestedByPub = aiRev({ status: 'in_review', aiRequestedBy: 'u-pub', lastEditedBy: 'u-editor' });
    expect(allowed('approve', requestedByPub, publisher, policy)).toBe(false);
    expect(allowed('approve', aiRev({ status: 'in_review', lastEditedBy: 'u-pub' }), publisher, policy)).toBe(false);
    expect(allowed('approve', requestedByPub, otherPublisher, policy)).toBe(true);
  });
});

describe('a policy that lets the author approve AI text (REQ-CMS-001, constitution §5 2027-01-01)', () => {
  const own = { editorRoles: ['editor'], publisherRoles: ['publisher', 'editor'], aiSelfApproval: true };
  const mine = (patch: Partial<Revision> = {}) => rev({ status: 'in_review', aiRequestedBy: 'u-editor', ...patch });

  it('lets the editor who asked for an ordinary page approve and publish it', () => {
    expect(allowed('approve', mine(), editor, own)).toBe(true);
    expect(allowed('publish', mine({ status: 'approved' }), editor, own)).toBe(true);
  });

  it('still needs claims resolved, a role and a person', () => {
    expect(allowed('submit', mine({ status: 'draft', claimsResolved: false }), editor, own)).toBe(false);
    expect(allowed('approve', mine(), person('u-x', 'viewer'), own)).toBe(false);
    expect(allowed('approve', mine(), ai, own)).toBe(false);
  });

  it('never applies to protected content', () => {
    const locked = mine({ protectedReviewer: 'faith-reviewer', aiRequestedBy: 'u-rev' });
    expect(allowed('approve', locked, editor, own)).toBe(false);
    expect(allowed('approve', locked, reviewer, own)).toBe(false);
  });
});

describe('protected content', () => {
  const locked = (patch: Partial<Revision> = {}) => rev({ status: 'in_review', protectedReviewer: 'faith-reviewer', ...patch });

  it('is approved only by its named reviewer role, not by an ordinary publisher', () => {
    expect(decide('approve', locked(), publisher, policy)).toEqual({ allowed: false, reason: 'protected content needs the faith-reviewer role' });
    expect(allowed('approve', locked(), reviewer, policy)).toBe(true);
    expect(allowed('publish', locked({ status: 'approved' }), publisher, policy)).toBe(true);
  });

  it('can never be edited by AI', () => {
    expect(aiMayEdit(locked())).toBe(false);
    expect(aiMayEdit(rev())).toBe(true);
  });
});

describe('policy', () => {
  it('must name editor and publisher roles; an incomplete policy refuses everything', () => {
    expect(checkPolicy(policy)).toEqual([]);
    expect(checkPolicy({ editorRoles: [], publisherRoles: [] })).toHaveLength(2);
    expect(decide('submit', rev(), editor, { editorRoles: ['editor'], publisherRoles: [] })).toEqual({ allowed: false, reason: 'the publishing policy is incomplete' });
  });
});
