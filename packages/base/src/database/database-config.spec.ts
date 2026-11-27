import { MIGRATIONS } from '../migrations';
import { buildDataSourceOptions, ENTITIES } from './database-config';

describe('buildDataSourceOptions', () => {
  it('builds postgres options from config without connecting, with synchronize off', () => {
    const options = buildDataSourceOptions({
      host: 'db.local',
      port: 5433,
      username: 'whitebank',
      password: 'secret',
      database: 'whitebank',
    });

    expect(options).toMatchObject({
      type: 'postgres',
      host: 'db.local',
      port: 5433,
      database: 'whitebank',
      synchronize: false,
      migrationsRun: false,
      migrationsTransactionMode: 'each',
    });
    expect(options.entities).toEqual(ENTITIES);
    expect(options.migrations).toEqual(MIGRATIONS);
  });
});
