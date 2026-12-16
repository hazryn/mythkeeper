import { MigrationInterface, QueryRunner } from "typeorm";

export class StoryClock1797377159704 implements MigrationInterface {
    name = 'StoryClock1797377159704'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "clock" integer`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "clock"`);
    }

}
