import { colors, radius, semantic, shadow, typography } from './tokens.js';

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

/**
 * Renders the tokens as a Tailwind v4 `@theme` block. Apps import the generated
 * `@sarfaesi/design-tokens/theme.css`, so utilities like `bg-navy-800`,
 * `text-accent` and `rounded-lg` come straight from the brand tokens.
 */
export function renderThemeCss(): string {
  const lines: string[] = [];
  for (const [scale, shades] of Object.entries(colors)) {
    for (const [shade, hex] of Object.entries(shades))
      lines.push(`  --color-${scale}-${shade}: ${hex};`);
  }
  for (const [name, hex] of Object.entries(semantic))
    lines.push(`  --color-${kebab(name)}: ${hex};`);
  lines.push(`  --font-sans: ${typography.fontFamily.sans};`);
  lines.push(`  --font-mono: ${typography.fontFamily.mono};`);
  for (const [name, value] of Object.entries(radius)) lines.push(`  --radius-${name}: ${value};`);
  for (const [name, value] of Object.entries(shadow)) lines.push(`  --shadow-${name}: ${value};`);
  return `/* Generated from @sarfaesi/design-tokens. Do not edit by hand. */\n@theme {\n${lines.join('\n')}\n}\n`;
}
