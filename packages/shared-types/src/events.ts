/** Domain events (SO-ARCH-001 §11.1). Versioned so consumers can evolve. */
export const EVENT_TYPES = [
  'USER_REGISTERED',
  'AUCTION_DISCOVERED',
  'AUCTION_UPDATED',
  'AUCTION_CANCELLED',
  'DOCUMENT_UPLOADED',
  'OCR_COMPLETED',
  'DOCUMENT_CLASSIFIED',
  'ASSET_VERIFIED',
  'REPORT_GENERATED',
  'SUBSCRIPTION_ACTIVATED',
  'PAYMENT_COMPLETED',
  'APPOINTMENT_CONFIRMED',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface DomainEvent<TPayload = Record<string, unknown>> {
  id: string;
  type: EventType;
  version: number;
  occurredAt: string;
  aggregateType: string;
  aggregateId: string;
  payload: TPayload;
}
