import { setPool as inject } from '../src/config/database.js';
// Controller unit tests mock only domain SQL. The integration suite runs real transactions.
export function setPool(pool) {
  inject({
    ...pool,
    connect: async () => ({
      release() {},
      query(sql, params) {
        if (/^(BEGIN|COMMIT|ROLLBACK)|pg_advisory_xact_lock|set_config|FROM webhook_events/.test(sql))
          return { rows: [] };
        if (/INSERT INTO webhook_events/.test(sql)) return { rows: [{ event_id: params[0] }] };
        return pool.query(sql, params);
      },
    }),
  });
}
