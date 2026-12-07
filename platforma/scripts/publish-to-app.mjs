// Kopira build (dist/) u ../app/ koji GitHub Pages služi na /app/.
// Popunjen app/config.js se NE prepisuje praznim šablonom.
import { cpSync, existsSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, '../dist');
const app = resolve(here, '../../app');
const cfg = resolve(app, 'config.js');
const saved = existsSync(cfg) ? readFileSync(cfg, 'utf8') : null;
const filled = saved && /supabaseUrl:\s*['"`]https?:\/\//.test(saved);

rmSync(app, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
cpSync(dist, app, { recursive: true });
if (filled) writeFileSync(cfg, saved);
console.log('Platforma objavljena u /app' + (filled ? ' (zadržan postojeći config.js)' : ''));
