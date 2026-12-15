import { Injectable } from '@nestjs/common';

/** What is being painted right now, per campaign, so the screens can show a loader on it. Kept apart from the painters so the session can read it without depending on them. */
class PaintingJobs {
  private readonly running = new Map<string, Set<string>>();

  painting(campaignId: string): ReadonlySet<string> {
    return this.running.get(campaignId) ?? new Set();
  }

  /** Marks one thing as being painted until the job settles. False when it already is. */
  start(campaignId: string, key: string): boolean {
    const set = this.running.get(campaignId) ?? new Set<string>();
    if (set.has(key)) return false;
    set.add(key);
    this.running.set(campaignId, set);
    return true;
  }

  done(campaignId: string, key: string): void {
    const set = this.running.get(campaignId);
    set?.delete(key);
    if (set && !set.size) this.running.delete(campaignId);
  }
}

/** People whose portraits are being painted, by NPC id. */
@Injectable()
export class PortraitJobs extends PaintingJobs {}

/** Places whose scene picture is being drawn or painted, by location id. */
@Injectable()
export class SceneJobs extends PaintingJobs {}
