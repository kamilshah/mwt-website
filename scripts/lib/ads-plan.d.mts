// Types for the parts of ads-plan.mjs that the staff ads page uses.
import type { Client, Finding, Operation } from './ads-client.mjs';
import type { Campaign } from './ads-rules.mjs';
export type Planned = { label: string; request: Operation };
export function checkAccountKind(client: Client, wanted: { live: boolean; currency: string }): Promise<void>;
export function findCampaign(client: Client, name: string): Promise<string | null>;
export function plan(campaign: Campaign, account: null, customerId: string): { operations: Planned[]; differs: string[]; notes: string[] };
export function describeError(error: Finding, operations: Planned[]): string;
export function readBack(client: Client, campaign: Campaign, customerId: string): Promise<{ there: boolean | 'several' | null; problems: string[] }>;
