import { MigrationInterface, QueryRunner } from "typeorm";

export class WorldPlaces1797426111350 implements MigrationInterface {
    name = 'WorldPlaces1797426111350'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "world_places" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "world_id" character varying(60) NOT NULL, "area" character varying(80) NOT NULL, "key" character varying(80) NOT NULL, "name" character varying(80) NOT NULL, "location" jsonb NOT NULL, "near" jsonb NOT NULL DEFAULT '[]', "lore" text, "image" character varying(300), "found" boolean NOT NULL DEFAULT false, "campaign_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_5b8a94d6ca8408330b92c3d230c" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_72ac59e39f96f546401fced800" ON "world_places"  ("world_id", "area", "key") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_72ac59e39f96f546401fced800"`);
        await queryRunner.query(`DROP TABLE "world_places"`);
    }

}
