import { MigrationInterface, QueryRunner } from "typeorm";

export class FactionStanding1797175912943 implements MigrationInterface {
    name = 'FactionStanding1797175912943'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "standing" jsonb NOT NULL DEFAULT '{}'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "standing"`);
    }

}
