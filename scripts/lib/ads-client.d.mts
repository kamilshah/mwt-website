// Types for the parts of ads-client.mjs that the staff ads page uses.
export class AdsError extends Error {}
export type Operation = Record<string, unknown>;
export type Finding = { code: string; operation?: number; path: { field: string; index?: number }[] };
export type Connection = { customerId: string; loginCustomerId?: string; token: string; fetchImpl?: typeof fetch };
export type Client = { search(step: string, query: string): Promise<Record<string, unknown>[]>; validate(operations: Operation[]): Promise<Finding[]> };
export function adsClient(connection: Connection): Client;
export function adsCreator(connection: Connection): { create(operations: Operation[]): Promise<{ outcome: 'created' | 'refused' | 'unknown'; errors?: Finding[] }> };
