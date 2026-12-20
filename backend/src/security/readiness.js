export function checkConfiguration(env = process.env) {
  if (env.NODE_ENV !== 'production') return;
  for (const key of [
    'CLERK_ISSUER',
    'CLERK_AUTHORIZED_PARTIES',
    'FRONTEND_ORIGINS',
    'SUPABASE_URL',
    ...(env.WARDLESS === 'true' ? ['SUPABASE_ANON_KEY'] : ['DATABASE_URL','SUPABASE_SERVICE_ROLE_KEY']),
  ]) {
    if (!env[key]?.trim()) throw Error('Missing configuration ' + key);
  }
  if (!env.CLERK_SECRET_KEY && !env.CLERK_JWT_KEY && !env.CLERK_PUBLISHABLE_KEY) throw Error('Missing Clerk verifier');
  const origins = env.FRONTEND_ORIGINS.split(',').map((x) => x.trim());
  const parties = env.CLERK_AUTHORIZED_PARTIES.split(',').map((x) => x.trim());
  for (const origin of [...origins, ...parties, env.CLERK_ISSUER, env.SUPABASE_URL]) {
    if (!origin.startsWith('https://') || origin.includes('*') || new URL(origin).origin !== origin)
      throw Error('Invalid HTTPS origin');
  }
  if (!origins.every((origin) => parties.includes(origin))) throw Error('Check authorized parties');
  if (
    env.DATABASE_SSL === 'false' ||
    env.PGSSLMODE === 'disable' ||
    env.NODE_TLS_REJECT_UNAUTHORIZED === '0' ||
    (env.WARDLESS !== 'true' && [...new URL(env.DATABASE_URL).searchParams.keys()].some((k) => /^ssl/i.test(k))) ||
    env.RATE_LIMIT_DISABLED === 'true'
  )
    throw Error('Unsafe production configuration');
  if (env.SUPABASE_STORAGE_BUCKET && env.SUPABASE_STORAGE_BUCKET !== 'waste-photos')
    throw Error('Unexpected photo bucket');
}
export async function checkRuntime(query) {
  const { rows } = await query(`SELECT NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole
 AND pg_has_role(current_user,'pwm_runtime','USAGE')
 AND NOT pg_has_role(current_user,'pwm_worker','USAGE')
 AND NOT has_table_privilege('public.security_audit_events','DELETE')
 AND NOT EXISTS(SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r'
 AND pg_has_role(current_user,relowner,'USAGE'))
 AND row_security_active('public.profiles') AND row_security_active('public.waste_reports')
 AS safe FROM pg_roles WHERE rolname=current_user`);
  if (rows[0]?.safe !== true) throw Error('Database runtime permissions unsafe or migration missing');
}
