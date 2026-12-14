import { MigrationInterface, QueryRunner } from "typeorm";

export class PlaceNotes1797123179690 implements MigrationInterface {
    name = 'PlaceNotes1797123179690'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "place_notes" jsonb NOT NULL DEFAULT '{}'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "place_notes"`);
    }

}
