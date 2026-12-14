import { MigrationInterface, QueryRunner } from "typeorm";

export class Finale1797122726183 implements MigrationInterface {
    name = 'Finale1797122726183'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "completed_at" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "finale" jsonb`);
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "sequel_of" uuid`);
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "legacy" jsonb NOT NULL DEFAULT '[]'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "legacy"`);
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "sequel_of"`);
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "finale"`);
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "completed_at"`);
    }

}
