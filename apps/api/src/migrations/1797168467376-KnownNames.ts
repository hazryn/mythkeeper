import { MigrationInterface, QueryRunner } from "typeorm";

/** What the table has heard of each person's name. Null on stories that predate it: the API reads their whole transcript once and fills it in. */
export class KnownNames1797168467376 implements MigrationInterface {
    name = 'KnownNames1797168467376'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "known_names" jsonb`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "known_names"`);
    }

}
