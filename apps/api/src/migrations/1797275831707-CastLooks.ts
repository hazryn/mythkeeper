import { MigrationInterface, QueryRunner } from "typeorm";

export class CastLooks1797275831707 implements MigrationInterface {
    name = 'CastLooks1797275831707'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "looks" jsonb NOT NULL DEFAULT '{}'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "looks"`);
    }

}
