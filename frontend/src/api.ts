// Typed client for the Payments Ledger API, plus a request log that the UI displays.

export type AccountType = 'CUSTOMER' | 'EXTERNAL';

export interface Account {
  id: number;
  ownerName: string;
  currency: string;
  balance: number;
  createdAt: string;
  accountType: AccountType;
}

export interface Transfer {
  id: number;
  fromAccountId: number;
  toAccountId: number;
  amount: number;
  currency: string;
  createdAt: string;
  reversalOf: number | null;
}

export interface LedgerEntry {
  id: number;
  transferId: number;
  accountId: number;
  amount: number;
  createdAt: string;
}

export interface Page<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface AccountMismatch {
  accountId: number;
  balance: number;
  entriesSum: number;
  difference: number;
}

export interface ReconciliationReport {
  checkedAt: string;
  balanced: boolean;
  ledgerTotal: number;
  accountsChecked: number;
  entriesChecked: number;
  mismatches: AccountMismatch[];
}

export interface WebhookEndpoint {
  id: number;
  url: string;
  createdAt: string;
}

export interface WebhookEndpointCreated extends WebhookEndpoint {
  secret: string;
}

/** RFC 9457 problem details, as returned by the API for every error. */
export interface Problem {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  instance?: string;
  errors?: Record<string, string>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly problem: Problem | null;

  constructor(status: number, problem: Problem | null, message: string) {
    super(message);
    this.status = status;
    this.problem = problem;
  }
}

export interface LogEntry {
  id: number;
  method: string;
  path: string;
  at: Date;
  ms: number;
  status: number | null;
  idempotencyKey?: string;
  requestBody?: string;
  responseBody?: string;
  error?: string;
}

// ---------------------------------------------------------------------------
// Base URL
// ---------------------------------------------------------------------------

const BASE_URL_KEY = 'ledger.apiBaseUrl';
export const DEFAULT_BASE_URL = normalize(import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8080');
export const LIVE_DEMO_URL = 'https://payments-ledger-5x7m.onrender.com';

let baseUrl = normalize(localStorage.getItem(BASE_URL_KEY) ?? DEFAULT_BASE_URL);

function normalize(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function getBaseUrl(): string {
  return baseUrl;
}

export function setBaseUrl(url: string): void {
  baseUrl = normalize(url);
  localStorage.setItem(BASE_URL_KEY, baseUrl);
}

// ---------------------------------------------------------------------------
// Request log (a tiny external store for useSyncExternalStore)
// ---------------------------------------------------------------------------

const MAX_LOG = 300;
let logEntries: LogEntry[] = [];
let logSeq = 0;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export const requestLog = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot(): LogEntry[] {
    return logEntries;
  },
  clear() {
    logEntries = [];
    emit();
  },
};

function record(entry: LogEntry) {
  logEntries = [entry, ...logEntries].slice(0, MAX_LOG);
  emit();
}

// ---------------------------------------------------------------------------
// Core request
// ---------------------------------------------------------------------------

interface RequestOptions {
  body?: string;
  idempotencyKey?: string;
}

async function request<T>(method: 'GET' | 'POST', path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json, application/problem+json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  // An empty key is sent as "no header", so the missing-key 400 can be tested too.
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;

  const entry: LogEntry = {
    id: ++logSeq,
    method,
    path,
    at: new Date(),
    ms: 0,
    status: null,
    idempotencyKey: opts.idempotencyKey || undefined,
    requestBody: opts.body,
  };
  const started = performance.now();

  let res: Response;
  try {
    res = await fetch(baseUrl + path, { method, headers, body: opts.body });
  } catch {
    entry.ms = performance.now() - started;
    entry.error = 'Network error';
    record(entry);
    // The browser hides why a request failed. On the hosted demo it is almost always the API
    // starting or restarting: the host's own error page has no CORS headers, so it looks the same.
    throw new ApiError(
      0,
      null,
      `The API at ${baseUrl} did not respond. It may be starting up or restarting, which takes about a minute on the free demo: try again shortly. If it keeps failing, check that the API is running and that this page's origin (${location.origin}) is in CORS_ALLOWED_ORIGINS.`,
    );
  }

  const text = await res.text();
  entry.ms = performance.now() - started;
  entry.status = res.status;
  entry.responseBody = text;
  record(entry);

  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const problem = data && typeof data === 'object' ? (data as Problem) : null;
    throw new ApiError(res.status, problem, problem?.detail ?? problem?.title ?? `HTTP ${res.status}`);
  }
  return data as T;
}

/**
 * Amounts are written into the JSON exactly as typed, so "10.50" stays a decimal and is not
 * rounded through a JS float. Anything that is not a plain number is sent as a string, which
 * lets the UI exercise the API's validation errors.
 */
function amountJson(raw: string): string {
  const trimmed = raw.trim();
  return /^-?\d+(\.\d+)?$/.test(trimmed) ? trimmed : JSON.stringify(trimmed);
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

export const api = {
  listAccounts: () => request<Account[]>('GET', '/accounts'),

  getAccount: (id: number) => request<Account>('GET', `/accounts/${id}`),

  createAccount: (ownerName: string, currency: string) =>
    request<Account>('POST', '/accounts', { body: JSON.stringify({ ownerName, currency }) }),

  entries: (accountId: number, page: number, size: number) =>
    request<Page<LedgerEntry>>('GET', `/accounts/${accountId}/entries?page=${page}&size=${size}`),

  deposit: (accountId: number, amount: string, idempotencyKey: string) =>
    request<Transfer>('POST', `/accounts/${accountId}/deposits`, {
      body: `{"amount":${amountJson(amount)}}`,
      idempotencyKey,
    }),

  transfer: (fromAccountId: number, toAccountId: number, amount: string, idempotencyKey: string) =>
    request<Transfer>('POST', '/transfers', {
      body: `{"fromAccountId":${fromAccountId},"toAccountId":${toAccountId},"amount":${amountJson(amount)}}`,
      idempotencyKey,
    }),

  getTransfer: (id: number) => request<Transfer>('GET', `/transfers/${id}`),

  reverse: (id: number) => request<Transfer>('POST', `/transfers/${id}/reverse`),

  reconcile: () => request<ReconciliationReport>('GET', '/admin/reconciliation'),

  listWebhooks: () => request<WebhookEndpoint[]>('GET', '/webhook-endpoints'),

  createWebhook: (url: string) =>
    request<WebhookEndpointCreated>('POST', '/webhook-endpoints', { body: JSON.stringify({ url }) }),
};

export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'key-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export function toApiError(e: unknown): ApiError {
  return e instanceof ApiError ? e : new ApiError(0, null, e instanceof Error ? e.message : String(e));
}
