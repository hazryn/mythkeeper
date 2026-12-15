import { MigrationInterface, QueryRunner } from "typeorm";

export class Companions1797286848397 implements MigrationInterface {
    name = 'Companions1797286848397'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "companions" text array NOT NULL DEFAULT '{}'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "companions"`);
    }

}
