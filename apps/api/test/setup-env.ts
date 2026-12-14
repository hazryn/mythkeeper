import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://mythkeeper:mythkeeper@127.0.0.1:5480/mythkeeper_test';
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'mk-storage-'));
process.env.PUBLIC_ORIGIN = 'https://test.local:5065';
// The machine's own .env may point clones at a second GPU; the tests describe the one-card table unless they say otherwise.
process.env.LIVE_CLONES = '0';
// Scene pictures go to a fake ComfyUI (FakeImages.edit); the real one is the laptop's.
process.env.COMFY_EDIT_URL = 'http://kontext.test';
