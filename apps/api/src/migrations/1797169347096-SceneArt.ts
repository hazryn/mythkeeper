import { MigrationInterface, QueryRunner } from "typeorm";

/** Scene pictures redrawn as the story goes: a lasting one per place (the body stays in the cellar) and the moment on screen now. */
export class SceneArt1797169347096 implements MigrationInterface {
    name = 'SceneArt1797169347096'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" ADD "scene_art" jsonb NOT NULL DEFAULT '{"base": {}, "now": null}'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "campaigns" DROP COLUMN "scene_art"`);
    }

}
