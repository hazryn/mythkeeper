import { MigrationInterface, QueryRunner } from "typeorm";

export class CampaignGoals1797185067374 implements MigrationInterface {
    name = 'CampaignGoals1797185067374'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "goals" jsonb NOT NULL DEFAULT '[]'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "goals"`);
    }

}
