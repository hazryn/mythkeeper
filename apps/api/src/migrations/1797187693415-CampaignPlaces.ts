import { MigrationInterface, QueryRunner } from "typeorm";

export class CampaignPlaces1797187693415 implements MigrationInterface {
    name = 'CampaignPlaces1797187693415'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "places" jsonb NOT NULL DEFAULT '[]'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "places"`);
    }

}
