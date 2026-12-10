import { MigrationInterface, QueryRunner } from 'typeorm';

/** Invalidates every refresh session issued before a secret or credential rotation. */
export class RevokeLegacySessions1796605600000 implements MigrationInterface {
  name = 'RevokeLegacySessions1796605600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`UPDATE "users" SET "refreshToken" = NULL WHERE "refreshToken" IS NOT NULL`);
  }

  async down(): Promise<void> {
    // Revoked refresh sessions cannot be restored because their credentials are intentionally removed.
  }
}
