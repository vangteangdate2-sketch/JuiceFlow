import type { KhqrProviderName } from '../types';
import { AbaPayWayProvider } from './abaPayway';
import { AcledaKhqrProvider } from './acleda';
import { BakongKhqrProvider } from './bakong';
import type { KhqrProvider } from './types';

const providers: Record<KhqrProviderName, KhqrProvider> = {
  bakong: new BakongKhqrProvider(),
  aba_payway: new AbaPayWayProvider(),
  acleda: new AcledaKhqrProvider(),
};

export function resolveConfiguredProviderName(): KhqrProviderName {
  const raw = (process.env.KHQR_PROVIDER || 'bakong').trim().toLowerCase();
  if (raw === 'aba_payway' || raw === 'aba' || raw === 'payway') {
    return 'aba_payway';
  }
  if (raw === 'acleda') {
    return 'acleda';
  }
  return 'bakong';
}

export function getActiveKhqrProvider(): KhqrProvider {
  return providers[resolveConfiguredProviderName()];
}

export function getKhqrProviderBySlug(slug: string): KhqrProvider | null {
  const normalized = slug.trim().toLowerCase();
  if (normalized === 'bakong') return providers.bakong;
  if (normalized === 'aba' || normalized === 'aba_payway' || normalized === 'payway') {
    return providers.aba_payway;
  }
  if (normalized === 'acleda') return providers.acleda;
  return null;
}

export function getKhqrProviderByName(name: KhqrProviderName): KhqrProvider {
  return providers[name];
}
