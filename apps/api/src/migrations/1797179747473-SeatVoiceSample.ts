import { MigrationInterface, QueryRunner } from "typeorm";

export class SeatVoiceSample1797179747473 implements MigrationInterface {
    name = 'SeatVoiceSample1797179747473'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "seats" ADD "voice_sample" jsonb`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "seats" DROP COLUMN "voice_sample"`);
    }

}
