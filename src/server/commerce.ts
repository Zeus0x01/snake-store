import type { CommerceConfig } from '@/lib/commerce';
import { instapayEnabled } from '@/lib/instapay';
import { shippingConfigFromSettings } from '@/lib/money';
import { DEFAULT_CHECKOUT, DEFAULT_GENERAL, getSetting } from '@/server/settings';

/**
 * Resolves the single storefront commerce config from DB settings + runtime
 * InstaPay capability, using the same rules as order creation and checkout.
 */
export async function getCommerceConfig(): Promise<CommerceConfig> {
  const [general, checkout] = await Promise.all([
    getSetting<typeof DEFAULT_GENERAL>('general'),
    getSetting<typeof DEFAULT_CHECKOUT>('checkout'),
  ]);
  return {
    shipping: shippingConfigFromSettings(general),
    instapayEnabled: Boolean(checkout.instapayEnabled) && instapayEnabled(),
    codEnabled: Boolean(checkout.codEnabled),
    checkoutNote: String(checkout.checkoutNote || ''),
    shippingInfo: String(checkout.shippingInfo || ''),
  };
}
