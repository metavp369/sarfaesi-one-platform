/**
 * Provider-agnostic AI interface (ARCH §8.5, ADR-010). Business modules call
 * this, never a vendor SDK, so models can change without touching them.
 *
 * Inputs reaching an implementation must already be PII-redacted
 * (see PiiRedactor) and, for borrower documents, covered by an active
 * `ai_document_analysis` consent. Borrower documents are never used to train
 * shared models (ARCH §19.1).
 */

export type DocumentKind =
  | 'demand_notice_13_2'
  | 'possession_notice_13_4'
  | 'auction_notice'
  | 'sale_notice'
  | 'drt_application'
  | 'court_order'
  | 'bank_letter'
  | 'other';

export interface DocumentInput {
  /** Redacted text from OCR or the text layer. */
  text: string;
  language?: 'en' | 'hi' | 'mr';
  pageCount?: number;
  /** Redacted text per page, when page numbers matter for evidence. */
  pages?: string[];
}

export interface Citation {
  /** Quoted span from the input or from a legal source. */
  quote: string;
  sourceRef: string;
}

export interface ClassifyResult {
  kind: DocumentKind;
  confidence: number;
}

export interface ExtractedField {
  name: string;
  value: string | null;
  confidence: number;
  evidence: Citation | null;
}

export interface ExtractResult {
  fields: ExtractedField[];
  /** Providers that classify while extracting report it here, saving a call. */
  documentKind?: DocumentKind;
  documentKindConfidence?: number;
  /** Distinct properties the document offers; >1 means fields need a person to split them. */
  propertyCount?: number;
}

export interface NoticeInput extends DocumentInput {
  kind: DocumentKind;
  outputLanguage: 'en' | 'hi' | 'mr';
}

/** Mirrors the PRD §4.5 "Your document explanation" output. */
export interface ExplainResult {
  documentType: string;
  issuedBy: string | null;
  summary: string;
  importantDates: Array<{ label: string; date: string; evidence: Citation }>;
  statutoryProvisions: Citation[];
  missingInformation: string[];
  questionsForAdvocate: string[];
  /** Always true: the platform gives general information, not legal advice. */
  requiresProfessionalReview: true;
}

export interface ReportInput {
  assetId: string;
  facts: Array<{ field: string; value: string; evidence: Citation }>;
}

export interface ReportResult {
  sections: Array<{ heading: string; body: string; citations: Citation[] }>;
}

export interface AIProvider {
  classifyDocument(input: DocumentInput): Promise<ClassifyResult>;
  extractFields(input: DocumentInput): Promise<ExtractResult>;
  explainNotice(input: NoticeInput): Promise<ExplainResult>;
  generateReport(input: ReportInput): Promise<ReportResult>;
}

export const AI_PROVIDER = Symbol('AI_PROVIDER');
