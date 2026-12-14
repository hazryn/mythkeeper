import { MigrationInterface, QueryRunner } from "typeorm";

export class Combat1797116550438 implements MigrationInterface {
    name = 'Combat1797116550438'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "encounter" jsonb`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "encounter"`);
    }

}
