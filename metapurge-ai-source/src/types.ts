export type PlanId = 'free' | 'pro';
export type MediaKind = 'image' | 'video';
export type RiskLevel = 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type CleaningMode = 'lossless' | 'deep_facebook';
export type OutputImageFormat = 'original' | 'jpeg' | 'png' | 'webp';
export type CameraExifProfile = 'none' | 'iphone16pro' | 'sonya7iv' | 'canoneosr5' | 'samsungs24ultra';
export type PlatformPreset = 'facebook' | 'instagram' | 'tiktok' | 'pinterest' | 'etsy' | 'custom';

export interface PlanDefinition {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyPrice: number;
  yearlyPrice: number;
  annualTotalPrice: number;
  guestDailyLimit: number;
  signedInDailyLimit: number;
  dailyLimit: number;
  monthlyLimit: number;
  unlimited: boolean;
  maxFileSizeMb: number;
  maxBatchFiles: number;
  videoEnabled: boolean;
  urlImportEnabled: boolean;
  deepNaturalizeEnabled: boolean;
  cameraExifEnabled: boolean;
  priorityProcessing: boolean;
  popular?: boolean;
  features: string[];
}

export interface UsageSummary {
  usedToday: number;
  usedThisMonth: number;
  imagesCleanedToday?: number;
  dailyLimit: number;
  monthlyLimit: number;
  remainingToday: number;
  remainingMonth: number;
  unlimited: boolean;
  imageUnlimited?: boolean;
  lifetimeFree?: boolean;
}

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'superadmin';
  plan: PlanId;
  billingCycle: 'monthly' | 'yearly';
  subscriptionStatus: 'active' | 'paused' | 'canceled';
  createdAt: string;
}

export interface MetadataFinding {
  category:
    | 'C2PA'
    | 'IPTC_AI'
    | 'XMP_AI'
    | 'EXIF_AI'
    | 'PNG_CHUNK'
    | 'VIDEO_ATOM'
    | 'PRIVACY_GPS'
    | 'DEVICE_EXIF'
    | 'CONTAINER';
  severity: 'critical' | 'high' | 'medium' | 'low';
  label: string;
  key: string;
  value: string;
  facebookImpact: string;
}

export interface InspectionReport {
  kind: MediaKind;
  mimeType: string;
  extension: string;
  fileSize: number;
  sha256: string;
  width?: number;
  height?: number;
  durationSec?: number;
  videoCodec?: string;
  audioCodec?: string;
  hasC2PA: boolean;
  hasIPTCAI: boolean;
  hasXMPAI: boolean;
  hasEXIF: boolean;
  hasGPS: boolean;
  hasPNGChunks: boolean;
  detectedTools: string[];
  riskScore: number;
  riskLevel: RiskLevel;
  totalTagsFound: number;
  findings: MetadataFinding[];
  rawTags: Record<string, string>;
}

export interface CleaningOptions {
  mode: CleaningMode;
  platform: PlatformPreset;
  outputFormat: OutputImageFormat;
  cameraExifProfile: CameraExifProfile;
  hashReset: boolean;
  quality: number;
}

export interface ClientJob {
  id: string;
  originalName: string;
  sourceType: 'upload' | 'url' | 'gdrive' | 'demo';
  sourceUrl?: string;
  kind: MediaKind;
  status: 'inspected' | 'cleaning' | 'cleaned' | 'error';
  errorMessage?: string;
  outputName?: string;
  beforeReport: InspectionReport;
  afterReport?: InspectionReport;
  cleaningOptions?: CleaningOptions;
  createdAt: string;
  cleanedAt?: string;
  expiresAt: string;
  previewUrl: string;
  cleanedPreviewUrl?: string;
  downloadUrl?: string;
  auditUrl?: string;
}

export interface InvoiceRecord {
  id: string;
  plan: string;
  billingCycle: string;
  amountUsd: number;
  status: string;
  cardLast4: string;
  createdAt: string;
}
