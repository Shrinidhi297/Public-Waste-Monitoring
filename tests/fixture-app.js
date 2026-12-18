// Only legacy controller unit tests import this wrapper. Production imports src/app.js.
import express from 'express';
import app from '../src/app.js';
const fixture = express();
fixture.use((req, res, next) => {
  const match = /^Bearer ([a-f0-9-]{36})$/i.exec(req.headers.authorization || '');
  if (match && process.env.NODE_ENV !== 'production') {
    const role = req.headers['x-test-role'] || 'admin';
    req.user = { id: match[1], role, is_active: true, tokenClaims: { sub: 'clerk_' + match[1] } };
  }
  next();
});
// Exercise archived controller behavior separately from the two-role policy.
import driver from '../src/routes/driver.js';
import verification from '../src/routes/verification.js';
import { errorHandler } from '../src/app.js';
fixture.use('/api/v1/driver', express.json(), driver, errorHandler);
fixture.use('/api/v1/verification', express.json(), verification, errorHandler);
fixture.use(app);
export default fixture;
