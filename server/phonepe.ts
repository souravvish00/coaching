/**
 * PhonePe Payment Gateway, Standard Checkout v2 (OAuth client credentials).
 * https://developer.phonepe.com/payment-gateway/website-integration/standard-checkout/api-integration/api-integration-website
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { fail } from './auth';

function config() {
  const env = process.env.PHONEPE_ENV === 'production' ? 'PRODUCTION' : 'SANDBOX';
  const get = (k: string) => process.env[`PHONEPE_${env}_${k}`] || '';
  const id = get('CLIENT_ID'), secret = get('CLIENT_SECRET'), version = get('CLIENT_VERSION') || '1';
  const app = (process.env.APP_URL || '').replace(/\/$/, '');
  if (!id || !secret || !app) return null;
  // Overriding the address is for automated tests only and is ignored in production.
  const test = process.env.NODE_ENV !== 'production' && process.env.PHONEPE_TEST_URL;
  const auth = test ? `${test}/token` : env === 'PRODUCTION' ? 'https://api.phonepe.com/apis/identity-manager/v1/oauth/token'
    : 'https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token';
  const pg = test || (env === 'PRODUCTION' ? 'https://api.phonepe.com/apis/pg' : 'https://api-preprod.phonepe.com/apis/pg-sandbox');
  return { id, secret, version, app, auth, pg };
}
export const ready = () => !!config();
const need = () => config() || fail(503, 'Online payment is not set up yet. Please contact the institute.');

let token = { value: '', until: 0, key: '' };
async function accessToken(c: NonNullable<ReturnType<typeof config>>) {
  const key = c.auth + c.id;
  if (token.key === key && Date.now() < token.until) return token.value;
  const r = await fetch(c.auth, {
    method: 'POST', signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.id, client_version: c.version, client_secret: c.secret, grant_type: 'client_credentials' }),
  });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new GatewayError(r.status, 'PhonePe rejected the client ID or secret');
  token = { key, value: d.access_token, until: d.expires_at * 1000 - 60_000 };
  return token.value;
}
export class GatewayError extends Error { constructor(public http: number, message: string) { super(message); } }

async function request(path: string, body?: object) {
  const c = need()!;
  const r = await fetch(c.pg + path, {
    method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json', Authorization: `O-Bearer ${await accessToken(c)}` },
    body: body && JSON.stringify(body),
  });
  if (r.status === 401) token.until = 0;
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new GatewayError(r.status, `PhonePe request failed (${r.status} ${d.code || ''})`);
  return d;
}
export const createPayment = (ref: string, rupees: number, seconds: number): Promise<{ redirectUrl: string }> => request('/checkout/v2/pay', {
  merchantOrderId: ref, amount: rupees * 100, expireAfter: seconds,
  paymentFlow: { type: 'PG_CHECKOUT', merchantUrls: { redirectUrl: `${need()!.app}/payment-return?order=${ref}` } },
});
export const orderStatus = (ref: string) => request(`/checkout/v2/order/${encodeURIComponent(ref)}/status?details=false`);
export const startRefund = (refundRef: string, orderRef: string, rupees: number) =>
  request('/payments/v2/refund', { merchantRefundId: refundRef, originalMerchantOrderId: orderRef, amount: rupees * 100 });
export const refundStatus = (refundRef: string) => request(`/payments/v2/refund/${encodeURIComponent(refundRef)}/status`);

/** Webhooks carry SHA256("username:password") as set in the PhonePe dashboard. */
export function validWebhook(header: unknown) {
  const u = process.env.PHONEPE_WEBHOOK_USERNAME, p = process.env.PHONEPE_WEBHOOK_PASSWORD;
  if (!u || !p) return false;
  const want = createHash('sha256').update(`${u}:${p}`).digest('hex');
  const got = String(header || '').replace(/^SHA256\s*/i, '').trim().toLowerCase();
  return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
