import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { verifyClerkToken } from '../src/middlewares/auth.js';
import { referenceRows, usePublicReference } from '../src/services/supabaseReference.js';

test('Clerk public verification selects a rotating key and checks session and audience', async t => {
  const issuer = 'https://issuer.example.test';
  const options = { issuer, authorizedParties: ['https://app.example.test'], audience: 'portal' };
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const key = await exportJWK(publicKey);
  t.mock.method(global, 'fetch', async url => {
    assert.equal(String(url), issuer + '/.well-known/jwks.json');
    return Response.json({ keys: [{ ...key, kid: 'previous' }, { ...key, kid: 'current' }] });
  });
  const token = await new SignJWT({ sid: 'session', azp: options.authorizedParties[0] })
    .setProtectedHeader({ alg: 'RS256', kid: 'current' }).setIssuer(issuer)
    .setSubject('resident').setAudience('portal').setExpirationTime('5m').sign(privateKey);
  assert.equal((await verifyClerkToken(token, options)).sub, 'resident');
  await assert.rejects(verifyClerkToken(token, { ...options, audience: 'other' }));
  await assert.rejects(verifyClerkToken(token, { ...options, authorizedParties: ['https://other.test'] }));
});

test('Supabase public lookup only reads reference tables, respects denied access and prefers SQL', async t => {
  const env = { SUPABASE_URL: 'https://project.example.test', SUPABASE_ANON_KEY: 'public' };
  const original = { ...process.env };
  t.after(() => {
    for (const k of Object.keys(env)) {
      if (original[k] === undefined) delete process.env[k];
      else process.env[k] = original[k];
    }
  });
  Object.assign(process.env, env);
  assert.ok(usePublicReference(env));
  assert.equal(usePublicReference({ ...env, DATABASE_URL: 'postgres://local' }), false);
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(options.headers.apikey, 'public');
    assert.equal(options.redirect, 'error');
    if (url.pathname === '/rest/v1/wards') {
      assert.equal(url.searchParams.get('id'), 'eq.123');
      return Response.json([{ id: '123' }]);
    }
    assert.equal(url.searchParams.get('select'), 'id,code,name,description,color_code');
    assert.equal(url.searchParams.get('is_active'), 'eq.true');
    return new Response(null, { status: 403 });
  });
  assert.deepEqual(await referenceRows('wards', '123'), [{ id: '123' }]);
  await assert.rejects(referenceRows('profiles'), /Unknown reference/);
  await assert.rejects(referenceRows('waste_categories'), { code: 'REFERENCE_UNAVAILABLE' });
});
