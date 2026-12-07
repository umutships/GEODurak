import { QueryRunner } from 'typeorm';
import { InitialSchema1796605100000 } from './migrations/1796605100000-InitialSchema';

describe('InitialSchema1796605100000', () => {
  it('assumes administrator-provisioned extensions and creates PostGIS-backed entity columns', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    const migration = new InitialSchema1796605100000();

    await migration.up({ query } as unknown as QueryRunner);

    const statements = query.mock.calls.map(([sql]) => String(sql));
    expect(statements.join('\n')).not.toMatch(/CREATE\s+EXTENSION/i);
    expect(statements.join('\n')).toContain('geometry(Polygon,4326)');
    expect(statements.join('\n')).toContain('geometry(Point,4326)');
    expect(statements.join('\n')).toContain('uuid_generate_v4()');
    expect(statements.findIndex((sql) => sql.includes('CREATE TABLE "stations"')))
      .toBeLessThan(statements.findIndex((sql) => sql.includes('CREATE TABLE "drivers"')));
  });
});
