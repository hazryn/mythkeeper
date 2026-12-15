import { MigrationInterface, QueryRunner } from "typeorm";

/** The tone gains an erotica scale; every story plays at full strength, so existing ones get the maximum too. */
export class EroticaTone1797361452492 implements MigrationInterface {
    name = 'EroticaTone1797361452492'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`UPDATE "campaigns" SET "tone" = "tone" || '{"erotica":3}'::jsonb`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`UPDATE "campaigns" SET "tone" = "tone" - 'erotica'`);
    }

}
