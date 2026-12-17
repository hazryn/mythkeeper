import { MigrationInterface, QueryRunner } from "typeorm";

export class NpcBios1797445203718 implements MigrationInterface {
    name = 'NpcBios1797445203718'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "npc_states" ADD "bio" jsonb`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "npc_states" DROP COLUMN "bio"`);
    }

}
