// Writes dist/theme.css from the built tokens. Runs after tsup.
import { writeFileSync } from 'node:fs';
import { renderThemeCss } from './dist/index.js';

writeFileSync(new URL('./dist/theme.css', import.meta.url), renderThemeCss());
