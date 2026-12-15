import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddExclusionIdentity1797375104488 implements MigrationInterface {
  name = 'AddExclusionIdentity1797375104488';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "temporary_exclusion" (
                "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
                "ruleGroupId" integer,
                "parent" varchar,
                "type" varchar,
                "mediaServerId" varchar,
                "tmdbId" integer,
                "tvdbId" integer,
                "path" varchar,
                "libraryId" varchar
            )
        `);
    await queryRunner.query(`
            INSERT INTO "temporary_exclusion"(
                    "id",
                    "ruleGroupId",
                    "parent",
                    "type",
                    "mediaServerId"
                )
            SELECT "id",
                "ruleGroupId",
                "parent",
                "type",
                "mediaServerId"
            FROM "exclusion"
        `);
    await queryRunner.query(`
            DROP TABLE "exclusion"
        `);
    await queryRunner.query(`
            ALTER TABLE "temporary_exclusion"
                RENAME TO "exclusion"
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "exclusion"
                RENAME TO "temporary_exclusion"
        `);
    await queryRunner.query(`
            CREATE TABLE "exclusion" (
                "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
                "ruleGroupId" integer,
                "parent" varchar,
                "type" varchar,
                "mediaServerId" varchar
            )
        `);
    await queryRunner.query(`
            INSERT INTO "exclusion"(
                    "id",
                    "ruleGroupId",
                    "parent",
                    "type",
                    "mediaServerId"
                )
            SELECT "id",
                "ruleGroupId",
                "parent",
                "type",
                "mediaServerId"
            FROM "temporary_exclusion"
        `);
    await queryRunner.query(`
            DROP TABLE "temporary_exclusion"
        `);
  }
}
