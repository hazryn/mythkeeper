import { MigrationInterface, QueryRunner } from "typeorm";

/** The table always plays at full strength now (no session zero): every story, old ones included, gets the maximum tone and no limits. */
export class MaxTone1797157408127 implements MigrationInterface {
    name = 'MaxTone1797157408127'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`UPDATE "campaigns" SET "tone" = '{"horror":3,"gore":3,"humor":3,"violence":3,"swearing":3,"lines":"","veils":""}'::jsonb`);
    }

    public async down(): Promise<void> {
        // The earlier settings are gone for good; there is nothing to bring back.
    }

}
