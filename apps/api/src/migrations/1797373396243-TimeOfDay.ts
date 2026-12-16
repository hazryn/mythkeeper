import { MigrationInterface, QueryRunner } from "typeorm";

export class TimeOfDay1797373396243 implements MigrationInterface {
    name = 'TimeOfDay1797373396243'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "time_of_day" character varying(20)`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "time_of_day"`);
    }

}
