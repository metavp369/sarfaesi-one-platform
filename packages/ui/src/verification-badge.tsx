import type { VerificationStatus } from '@sarfaesi/shared-types';
import { cn } from './cn';

const styles: Record<VerificationStatus, string> = {
  verified: 'bg-success-50 text-verified',
  pending_review: 'bg-warning-50 text-pending-review',
  unverified: 'bg-neutral-100 text-unverified',
  rejected: 'bg-danger-50 text-danger-700',
  disputed: 'bg-danger-50 text-danger-700',
};

export interface VerificationBadgeProps {
  status: VerificationStatus;
  /** Localised label; the caller owns translation. */
  label: string;
  className?: string;
}

/** Shows whether a fact is evidence-backed. Provenance is a first-class UI element. */
export function VerificationBadge({ status, label, className }: VerificationBadgeProps) {
  return (
    <span
      data-status={status}
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium',
        styles[status],
        className,
      )}
    >
      {label}
    </span>
  );
}
