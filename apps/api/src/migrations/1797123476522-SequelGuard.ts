import { MigrationInterface, QueryRunner } from "typeorm";

export class SequelGuard1797123476522 implements MigrationInterface {
    name = 'SequelGuard1797123476522'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "lingering" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`CREATE UNIQUE INDEX "uq_campaign_sequel_of" ON "campaigns"  ("sequel_of") `);
        await queryRunner.query(`CREATE INDEX "ix_events_campaign_type" ON "game_events"  ("campaign_id", "type") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."ix_events_campaign_type"`);
        await queryRunner.query(`DROP INDEX "public"."uq_campaign_sequel_of"`);
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "lingering"`);
    }

}
