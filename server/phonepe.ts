
/**
 * Temporary compatibility module.
 *
 * PhonePe integration is currently disabled.
 * Cashfree is the active payment gateway.
 *
 * Historical PhonePe records remain in the database,
 * but cannot be verified or refunded automatically.
 */

export class GatewayError extends Error {
  http: number;

  constructor(message: string) {
    super(message);
    this.name = 'GatewayError';
    this.http = 410;
  }
}

export const ready = () => false;

export async function orderStatus(_ref: string): Promise<any> {
  throw new GatewayError('PhonePe integration is disabled.');
}

export async function refundStatus(
  _refundRef: string
): Promise<any> {
  throw new GatewayError('PhonePe integration is disabled.');
}

export async function startRefund(
  _refundRef: string,
  _orderRef: string,
  _amount: number
): Promise<any> {
  throw new GatewayError('PhonePe integration is disabled.');
}

export function validWebhook(_authorization: unknown): boolean {
  return false;
}
