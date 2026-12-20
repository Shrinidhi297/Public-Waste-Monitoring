import { setPool as inject } from '../src/config/database.js';
// Controller unit tests mock only domain SQL. The integration suite runs real transactions.
export function setPool(pool) {
  inject({
    ...pool,
    connect: async () => ({
      release() {},
      query(sql, params) {
        if (/^(BEGIN|COMMIT|ROLLBACK)|pg_advisory_xact_lock|set_config/.test(sql))
          return { rows: [] };
        return pool.query(sql, params);
      },
    }),
  });
}
