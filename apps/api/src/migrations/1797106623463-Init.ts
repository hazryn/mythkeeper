import { MigrationInterface, QueryRunner } from "typeorm";

export class Init1797106623463 implements MigrationInterface {
    name = 'Init1797106623463'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "characters" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "ruleset_id" character varying NOT NULL, "world_id" character varying NOT NULL, "name" character varying NOT NULL, "sheet" jsonb NOT NULL, "portrait" text, "portrait_prompt" text NOT NULL DEFAULT '', "portrait_pending" boolean NOT NULL DEFAULT false, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_9d731e05758f26b9315dac5e378" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "seats" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "campaign_id" uuid NOT NULL, "seat_no" smallint NOT NULL, "player_name" character varying(60), "creator" jsonb, "character_id" uuid, CONSTRAINT "uq_seat_campaign_no" UNIQUE ("campaign_id", "seat_no"), CONSTRAINT "PK_3fbc74bb4638600c506dcb777a7" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "campaigns" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "pack_id" character varying NOT NULL, "phase" character varying(20) NOT NULL DEFAULT 'lobby', "tone" jsonb NOT NULL, "voices" jsonb NOT NULL DEFAULT '{}', "chapter_id" character varying, "location_id" character varying, "npcs_present" text array NOT NULL DEFAULT '{}', "bond" text, "summary" text NOT NULL DEFAULT '', "suggestions" jsonb NOT NULL DEFAULT '{}', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_831e3fcd4fc45b4e4c3f57a9ee4" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "game_events" ("id" BIGSERIAL NOT NULL, "campaign_id" uuid NOT NULL, "turn_id" uuid, "type" character varying(40) NOT NULL, "payload" jsonb NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_250946158c7913ba536add1e602" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "ix_events_campaign" ON "game_events"  ("campaign_id", "id") `);
        await queryRunner.query(`CREATE TABLE "journal_entries" ("id" BIGSERIAL NOT NULL, "campaign_id" uuid NOT NULL, "seat" character varying(4) NOT NULL DEFAULT 'all', "kind" character varying(10) NOT NULL, "text" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_a70368e64230434457c8d007ab3" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "ix_journal_campaign" ON "journal_entries"  ("campaign_id", "id") `);
        await queryRunner.query(`CREATE TABLE "npc_states" ("campaign_id" uuid NOT NULL, "npc_id" character varying(60) NOT NULL, "attitude" smallint NOT NULL DEFAULT '0', "met" boolean NOT NULL DEFAULT false, CONSTRAINT "PK_b9086eb7063ad52dec475c8b4bf" PRIMARY KEY ("campaign_id", "npc_id"))`);
        await queryRunner.query(`CREATE TABLE "transcript_entries" ("id" BIGSERIAL NOT NULL, "campaign_id" uuid NOT NULL, "turn_id" uuid NOT NULL, "seq" integer NOT NULL DEFAULT '0', "speaker" character varying(60) NOT NULL, "speaker_name" character varying(80) NOT NULL, "text" text NOT NULL, "audio_url" text, "channel" character varying(20) NOT NULL DEFAULT 'play', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_3e5b2b4f31822aee184cf8ee281" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "ix_transcript_campaign" ON "transcript_entries"  ("campaign_id", "id") `);
        await queryRunner.query(`ALTER TABLE "seats" ADD CONSTRAINT "FK_6494fe26789f8b74ffc18772eb1" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "seats" ADD CONSTRAINT "FK_8cd4180d2535f21f7db8dcaebc1" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "seats" DROP CONSTRAINT "FK_8cd4180d2535f21f7db8dcaebc1"`);
        await queryRunner.query(`ALTER TABLE "seats" DROP CONSTRAINT "FK_6494fe26789f8b74ffc18772eb1"`);
        await queryRunner.query(`DROP INDEX "public"."ix_transcript_campaign"`);
        await queryRunner.query(`DROP TABLE "transcript_entries"`);
        await queryRunner.query(`DROP TABLE "npc_states"`);
        await queryRunner.query(`DROP INDEX "public"."ix_journal_campaign"`);
        await queryRunner.query(`DROP TABLE "journal_entries"`);
        await queryRunner.query(`DROP INDEX "public"."ix_events_campaign"`);
        await queryRunner.query(`DROP TABLE "game_events"`);
        await queryRunner.query(`DROP TABLE "campaigns"`);
        await queryRunner.query(`DROP TABLE "seats"`);
        await queryRunner.query(`DROP TABLE "characters"`);
    }

}
