/**
 * Masks personal data before text leaves our boundary for an AI provider
 * (DPDP Act data minimisation). Placeholders are numbered per kind so the
 * response can be re-filled locally with `restore`, and the mapping never
 * leaves the process.
 *
 * This is a first line of defence, not a guarantee: names and free-text
 * addresses need an NER pass, which belongs in the document pipeline.
 */

export type PiiKind = 'AADHAAR' | 'PAN' | 'MOBILE' | 'EMAIL' | 'ACCOUNT' | 'VID';

interface Rule {
  kind: PiiKind;
  pattern: RegExp;
  /** Index of the capture group holding the sensitive value; 0 = whole match. */
  group: number;
}

const RULES: Rule[] = [
  { kind: 'EMAIL', pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, group: 0 },
  // Runs first: account numbers only next to an account cue, so rupee amounts survive.
  {
    kind: 'ACCOUNT',
    pattern:
      /\b((?:loan\s+)?(?:a\/c|acc(?:ount)?|ac)\.?\s*(?:no\.?|number|#)?\s*[:.-]?\s*)([0-9][0-9 -]{7,20}[0-9])/gi,
    group: 2,
  },
  // Aadhaar Virtual ID: 16 digits, optionally in groups of four.
  { kind: 'VID', pattern: /\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b(?![ -]?\d)/g, group: 0 },
  // Aadhaar: 12 digits, first digit 2-9, optionally in groups of four.
  { kind: 'AADHAAR', pattern: /\b[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}\b(?![ -]?\d)/g, group: 0 },
  { kind: 'PAN', pattern: /\b[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z]\b/g, group: 0 },
  { kind: 'MOBILE', pattern: /(?<![\d])(?:\+91[ -]?|0)?[6-9]\d{4}[ -]?\d{5}(?![\d])/g, group: 0 },
];

export interface RedactionResult {
  text: string;
  /** placeholder -> original value. Keep in memory only. */
  mapping: Map<string, string>;
  counts: Partial<Record<PiiKind, number>>;
}

export function redactPii(input: string): RedactionResult {
  const mapping = new Map<string, string>();
  const byValue = new Map<string, string>();
  const counts: Partial<Record<PiiKind, number>> = {};
  let text = input;

  for (const rule of RULES) {
    text = text.replace(rule.pattern, (...args: unknown[]) => {
      const match = args[0] as string;
      const value = rule.group === 0 ? match : (args[rule.group] as string);
      if (!value || /\[[A-Z]+_\d+\]/.test(value)) return match;
      let placeholder = byValue.get(value);
      if (!placeholder) {
        counts[rule.kind] = (counts[rule.kind] ?? 0) + 1;
        placeholder = `[${rule.kind}_${counts[rule.kind]}]`;
        byValue.set(value, placeholder);
        mapping.set(placeholder, value);
      }
      return rule.group === 0 ? placeholder : match.replace(value, placeholder);
    });
  }
  return { text, mapping, counts };
}

export function restorePii(text: string, mapping: Map<string, string>): string {
  return text.replace(/\[[A-Z]+_\d+\]/g, (p) => mapping.get(p) ?? p);
}
