import { MigrationInterface, QueryRunner } from "typeorm";

export class SceneThingsAndOffers1797439279771 implements MigrationInterface {
    name = 'SceneThingsAndOffers1797439279771'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "things" jsonb NOT NULL DEFAULT '[]'`);
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "offers" jsonb NOT NULL DEFAULT '[]'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "offers"`);
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "things"`);
    }

}
