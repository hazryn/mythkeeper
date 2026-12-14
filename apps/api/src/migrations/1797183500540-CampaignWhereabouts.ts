import { MigrationInterface, QueryRunner } from "typeorm";

export class CampaignWhereabouts1797183500540 implements MigrationInterface {
    name = 'CampaignWhereabouts1797183500540'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "whereabouts" jsonb NOT NULL DEFAULT '{}'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "whereabouts"`);
    }

}
