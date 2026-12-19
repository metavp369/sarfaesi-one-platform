import { cn } from './cn';

export interface WordmarkProps {
  className?: string;
  inverse?: boolean;
}

/** Text wordmark until the vector logo is added to the repo. */
export function Wordmark({ className, inverse }: WordmarkProps) {
  return (
    <span
      className={cn('font-sans text-xl font-bold tracking-tight', className)}
      aria-label="SARFAESI ONE"
    >
      <span className={inverse ? 'text-white' : 'text-primary'}>SARFAESI</span>{' '}
      <span className="text-accent">ONE</span>
    </span>
  );
}
