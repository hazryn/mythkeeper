import { MigrationInterface, QueryRunner } from "typeorm";

export class SeatAway1797279390084 implements MigrationInterface {
    name = 'SeatAway1797279390084'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "seats" ADD "away" boolean NOT NULL DEFAULT false`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "seats" DROP COLUMN "away"`);
    }

}
