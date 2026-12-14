import { MigrationInterface, QueryRunner } from "typeorm";

export class GameDay1797176135088 implements MigrationInterface {
    name = 'GameDay1797176135088'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "game_day" integer`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "game_day"`);
    }

}
