import { describe, expect, it } from 'vitest';
import { brand, colors, renderThemeCss } from './index.js';

describe('design tokens', () => {
  it('anchors the brand colours from the PRD', () => {
    expect(brand.primary).toBe('#062B59');
    expect(brand.accent).toBe('#FF9700');
    expect(colors.navy[800]).toBe('#062B59');
    expect(colors.orange[500]).toBe('#FF9700');
  });

  it('renders a Tailwind v4 theme with brand utilities', () => {
    const css = renderThemeCss();
    expect(css).toContain('@theme {');
    expect(css).toContain('--color-navy-800: #062B59;');
    expect(css).toContain('--color-primary: #062B59;');
    expect(css).toContain('--color-accent: #FF9700;');
    expect(css).toContain('--color-pending-review:');
  });
});
