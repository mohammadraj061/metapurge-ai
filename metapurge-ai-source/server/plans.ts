import type { PlanDefinition, PlanId } from './types.ts';

export const PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: 'free',
    name: 'Free',
    tagline: '$0/forever · Unlimited Images · No signup required',
    monthlyPrice: 0,
    yearlyPrice: 0,
    annualTotalPrice: 0,
    guestDailyLimit: 1,
    signedInDailyLimit: 3,
    dailyLimit: 3,
    monthlyLimit: 90,
    unlimited: false,
    maxFileSizeMb: 50,
    maxBatchFiles: 20,
    videoEnabled: true,
    urlImportEnabled: true,
    deepNaturalizeEnabled: true,
    cameraExifEnabled: true,
    priorityProcessing: false,
    features: [
      'Unlimited image AI label cleaning (100% Free Forever)',
      '1 free video clean/day (no account)',
      '3 free video cleans/day (signed in)',
      'All 6 cleaning & naturalizing modes',
      'Google Drive & direct URL link import',
      'No signup required',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    tagline: 'Unlimited HD/4K video & image AI label cleaning + naturalizing',
    monthlyPrice: 7.99,
    yearlyPrice: 4.99,
    annualTotalPrice: 59.99,
    guestDailyLimit: 999999,
    signedInDailyLimit: 999999,
    dailyLimit: 999999,
    monthlyLimit: 999999,
    unlimited: true,
    maxFileSizeMb: 500,
    maxBatchFiles: 100,
    videoEnabled: true,
    urlImportEnabled: true,
    deepNaturalizeEnabled: true,
    cameraExifEnabled: true,
    priorityProcessing: true,
    popular: true,
    features: [
      'Unlimited HD/4K video + image AI label cleaning',
      'Up to 500 MB files & 100-file batch ZIP export',
      'All 6 cleaning & naturalizing modes + Camera EXIF',
      'Google Drive bulk import & Forensic JSON Audit',
      'Priority processing',
      'Cancel anytime',
    ],
  },
};

export const PLAN_LIST: PlanDefinition[] = [PLANS.free, PLANS.pro];

export function normalizePlanId(raw: unknown): PlanId {
  return raw === 'free' ? 'free' : 'pro';
}
