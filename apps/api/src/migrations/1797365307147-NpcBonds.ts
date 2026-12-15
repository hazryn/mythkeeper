import { MigrationInterface, QueryRunner } from "typeorm";

export class NpcBonds1797365307147 implements MigrationInterface {
    name = 'NpcBonds1797365307147'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "npc_states" ADD "bonds" jsonb NOT NULL DEFAULT '{}'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "npc_states" DROP COLUMN "bonds"`);
    }

}
