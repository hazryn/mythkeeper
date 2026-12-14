import { MigrationInterface, QueryRunner } from "typeorm";

export class CampaignExtras1797178274099 implements MigrationInterface {
    name = 'CampaignExtras1797178274099'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "extras" jsonb NOT NULL DEFAULT '[]'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "extras"`);
    }

}
