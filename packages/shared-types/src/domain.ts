/** Enumerations shared by the API, database CHECK constraints and clients. */

export const PROPERTY_TYPES = [
  'residential',
  'commercial',
  'industrial',
  'land',
  'agricultural',
  'other',
] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const AREA_UNITS = ['sq_ft', 'sq_m', 'sq_yd', 'acre', 'hectare', 'guntha'] as const;
export type AreaUnit = (typeof AREA_UNITS)[number];

/** Lifecycle of facts and records moving from extraction to publication (CTO rule 3). */
export const VERIFICATION_STATUSES = [
  'unverified',
  'pending_review',
  'verified',
  'rejected',
  'disputed',
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const PUBLICATION_STATUSES = ['draft', 'published', 'withdrawn', 'restricted'] as const;
export type PublicationStatus = (typeof PUBLICATION_STATUSES)[number];

export const AUCTION_STATUSES = [
  'announced',
  'upcoming',
  'live',
  'concluded',
  'sold',
  'unsold',
  'cancelled',
  'postponed',
  'stayed',
] as const;
export type AuctionStatus = (typeof AUCTION_STATUSES)[number];

export const POSSESSION_STATUSES = [
  'symbolic',
  'physical',
  'not_confirmed',
  'not_applicable',
] as const;
export type PossessionStatus = (typeof POSSESSION_STATUSES)[number];

export const INSTITUTION_TYPES = [
  'bank',
  'nbfc',
  'arc',
  'hfc',
  'cooperative_bank',
  'other',
] as const;
export type InstitutionType = (typeof INSTITUTION_TYPES)[number];

export const SOURCE_TYPES = [
  'bank_website',
  'auction_platform',
  'newspaper',
  'court_record',
  'government_record',
  'partner_api',
  'manual_entry',
  'user_upload',
] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const EXTRACTION_METHODS = ['manual', 'rule', 'ocr', 'ai', 'api'] as const;
export type ExtractionMethod = (typeof EXTRACTION_METHODS)[number];

/** Borrower module (PRD §4.4). */
export const LOAN_TYPES = ['home', 'commercial', 'business', 'other'] as const;
export type LoanType = (typeof LOAN_TYPES)[number];

export const CASE_STAGES = [
  'pre_npa',
  'npa_declared',
  'demand_notice_13_2',
  'objection_13_3a',
  'possession_notice_13_4',
  'physical_possession',
  'auction_notice',
  'auction_held',
  'drt_proceedings',
  'drat_proceedings',
  'settled',
  'closed',
  'unknown',
] as const;
export type CaseStage = (typeof CASE_STAGES)[number];

/** PRD §4.4: distinguish what the user told us from what we verified. */
export const DATA_ORIGINS = ['user_reported', 'document_derived', 'verified'] as const;
export type DataOrigin = (typeof DATA_ORIGINS)[number];

/**
 * Consent purposes (DPDP Act 2023: consent is per purpose, and withdrawable).
 * `account` is required to register; every other purpose is opt-in.
 */
export const CONSENT_PURPOSES = [
  'account',
  'borrower_document_processing',
  'ai_document_analysis',
  'professional_sharing',
  'marketing_communications',
  'whatsapp_notifications',
] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export const USER_STATUSES = ['pending', 'active', 'suspended', 'deleted'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const OTP_PURPOSES = ['register', 'login'] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];
