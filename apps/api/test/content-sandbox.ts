import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';

/** Specs that write content (new campaign packs) work on a copy of the content folder, pictures left out. Import this before anything that reads the config. */
const source = resolve(__dirname, '..', '..', '..', 'content');
export const CONTENT_SANDBOX = mkdtempSync(join(tmpdir(), 'mk-content-'));
const PICTURES = new Set(['.jpg', '.jpeg', '.png', '.webp']);
cpSync(source, CONTENT_SANDBOX, { recursive: true, filter: (src) => !PICTURES.has(extname(src).toLowerCase()) });
process.env.CONTENT_DIR = CONTENT_SANDBOX;
