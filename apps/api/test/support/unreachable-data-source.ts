import type { DataSource } from 'typeorm';

/**
 * A data source that fails the test if an adapter calls into the database in any way: a query, a
 * transaction, a query builder, a repository or a manager method (`manager.findOneBy(...)`,
 * `transaction(...)`, `createQueryBuilder()`). Reading a property is free; every property at any
 * depth is a function, and calling one records the attempt on `touched` and throws. A test asserts
 * `touched` was never called. Unit tests of the simulated core adapters share it; it lives outside
 * `src`, so it is not shipped.
 */
export function unreachableDataSource(): { dataSource: DataSource; touched: jest.Mock } {
  const touched = jest.fn(() => {
    throw new Error('The database must not be queried');
  });
  const reach: object = new Proxy(function unreachable() {}, {
    get: () => reach,
    apply: () => touched(),
  });
  return { dataSource: reach as unknown as DataSource, touched };
}
