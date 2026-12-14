import { Injectable } from '@nestjs/common';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { config } from '../config';

/** Files produced at runtime (speech, portraits) live under STORAGE_DIR and are served at /media/storage. */
@Injectable()
export class MediaService {
  async save(relPath: string, data: Buffer | Uint8Array): Promise<string> {
    const safe = relPath.replace(/\.\.+/g, '').replace(/^\/+/, '');
    const abs = join(config.storageDir, safe);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, data);
    return `/media/storage/${safe}`;
  }
}
