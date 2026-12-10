import { QueryRunner } from 'typeorm';
import { RevokeLegacySessions1796605600000 } from './migrations/1796605600000-RevokeLegacySessions';

describe('RevokeLegacySessions1796605600000', () => {
  it('clears every persisted refresh token', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    await new RevokeLegacySessions1796605600000().up({ query } as unknown as QueryRunner);

    expect(query).toHaveBeenCalledWith(
      'UPDATE "users" SET "refreshToken" = NULL WHERE "refreshToken" IS NOT NULL',
    );
  });
});
