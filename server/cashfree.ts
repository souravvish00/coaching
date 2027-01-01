/**
 * Cashfree Payment Gateway - Hosted Web Checkout.
 * Server-side API credentials are never sent to the browser.
 * Docs: https://www.cashfree.com/docs/payments/online/web/redirect
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

function config() {
  const env = process.env.CASHFREE_ENV === 'production' ? 'PRODUCTION' : 'SANDBOX';
  const id = process.env.CASHFREE_CLIENT_ID || '';
  const secret = process.env.CASHFREE_CLIENT_SECRET || '';
  const app = (process.env.APP_URL || '').replace(/\/$/, '');
  const apiVersion = process.env.CASHFREE_API_VERSION || '2025-01-01';
  if (!id || !secret || !app) return null;
  return {
    env,
    id,
    secret,
    app,
    apiVersion,
    base: env === 'PRODUCTION' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg',
  };
}

export const ready = () => !!config();
export const environment = () => config()?.env.toLowerCase() || 'sandbox';

export class GatewayError extends Error {
  constructor(public http: number, message: string, public code = '') {
    super(message);
    this.name = 'GatewayError';
  }
}

const need = () => {
  const c = config();
  if (!c) throw new GatewayError(503, 'Cashfree payment is not configured. Please contact the institute.');
  return c;
};

async function request<T = any>(path: string, method: 'GET' | 'POST', body?: object): Promise<T> {
  const c = need();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'x-api-version': c.apiVersion,
    'x-client-id': c.id,
    'x-client-secret': c.secret,
  };
  const response = await fetch(`${c.base}${path}`, {
    method,
    headers,
    signal: AbortSignal.timeout(20000),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = String(data.message || data.error_description || `Cashfree request failed (${response.status})`);
    throw new GatewayError(response.status, message, String(data.code || ''));
  }
  return data as T;
}

export interface CustomerDetails {
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
}

export interface CashfreeOrder {
  order_id: string;
  cf_order_id: string;
  order_status: string;
  order_amount: number;
  order_currency: string;
  payment_session_id: string;
}

/** Create a Cashfree order and return the session token required by Cashfree Web Checkout. */
export async function createPayment(
  ref: string,
  rupees: number,
  seconds: number,
  customer: CustomerDetails,
): Promise<{ orderId: string; paymentSessionId: string }> {
  const c = need();
  if (!Number.isFinite(rupees) || rupees < 1) throw new GatewayError(400, 'Payment amount must be at least ₹1.');
  const phone = customer.customerPhone.replace(/\D/g, '');
  if (phone.length < 10 || phone.length > 15) throw new GatewayError(400, 'A valid student mobile number is required for online payment.');

  const safeExpirySeconds = Math.max(20 * 60,Math.min(seconds, 29 * 24 * 60 * 60));const expiry = new Date(Date.now() + safeExpirySeconds * 1000).toISOString();
  const data = await request<CashfreeOrder>('/orders', 'POST', {
    order_id: ref,
    order_amount: Number(rupees.toFixed(2)),
    order_currency: 'INR',
    customer_details: {
      customer_id: String(customer.customerId).slice(0, 50),
      customer_name: customer.customerName.slice(0, 100),
      customer_email: customer.customerEmail.slice(0, 100),
      customer_phone: phone,
    },
    order_meta: {
      return_url: `${c.app}/payment-return?order=${encodeURIComponent(ref)}`,
    },
    order_expiry_time: expiry,
    order_note: 'Ohm Classes course purchase',
  });

  if (!data.payment_session_id || data.order_id !== ref) {
    throw new GatewayError(502, 'Cashfree did not return a valid payment session.');
  }
  return { orderId: data.order_id, paymentSessionId: data.payment_session_id };
}

export const orderStatus = (ref: string): Promise<CashfreeOrder> =>
  request(`/orders/${encodeURIComponent(ref)}`, 'GET');

export interface CashfreePaymentAttempt {
  cf_payment_id: string | number;
  payment_status: string;
  payment_amount: number;
  payment_currency: string;
  payment_group?: string;
  payment_message?: string;
}

export const paymentAttempts = (ref: string): Promise<CashfreePaymentAttempt[]> =>
  request(`/orders/${encodeURIComponent(ref)}/payments`, 'GET');

export async function startRefund(refundRef: string, orderRef: string, rupees: number) {
  const refund = await request<any>(`/orders/${encodeURIComponent(orderRef)}/refunds`, 'POST', {
    refund_id: refundRef,
    refund_amount: Number(rupees.toFixed(2)),
    refund_note: 'Refund initiated by Ohm Classes administrator',
  });
  return refund;
}

export const refundStatus = (refundRef: string, orderRef: string) =>
  request<any>(`/orders/${encodeURIComponent(orderRef)}/refunds/${encodeURIComponent(refundRef)}`, 'GET');

/** Cashfree signs timestamp + exact raw HTTP body using HMAC-SHA256, Base64. */
export function validWebhook(signature: unknown, timestamp: unknown, rawBody: unknown) {
  const c = config();
  if (!c || typeof signature !== 'string' || typeof timestamp !== 'string' || typeof rawBody !== 'string' || !rawBody) return false;
  const expected = createHmac('sha256', c.secret).update(`${timestamp}${rawBody}`, 'utf8').digest();
  let received: Buffer;
  try { received = Buffer.from(signature, 'base64'); } catch { return false; }
  return received.length === expected.length && timingSafeEqual(received, expected);
}
