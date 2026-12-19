import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Button, VerificationBadge, Wordmark } from './index';

describe('ui', () => {
  it('renders buttons as type=button by default so they never submit forms by accident', () => {
    const html = renderToStaticMarkup(<Button>Search</Button>);
    expect(html).toContain('type="button"');
    expect(html).toContain('bg-primary');
  });

  it('marks verification status for styling and tests', () => {
    const html = renderToStaticMarkup(
      <VerificationBadge status="pending_review" label="Pending review" />,
    );
    expect(html).toContain('data-status="pending_review"');
    expect(html).toContain('Pending review');
  });

  it('renders the wordmark with brand colours', () => {
    const html = renderToStaticMarkup(<Wordmark />);
    expect(html).toContain('text-accent');
  });
});
