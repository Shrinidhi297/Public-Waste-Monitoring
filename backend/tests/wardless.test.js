import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createServer } from 'node:http';
import { setTokenVerifier,resetTokenVerifier } from '../src/middlewares/auth.js';

test('original text IDs: wardless Express and SQL lifecycle',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  const legacy=readFileSync('docs/legacy-supabase.sql.txt','utf8');
  const tables=legacy.slice(legacy.indexOf('-- 2. PROFILES'),legacy.indexOf('-- ====='));
  assert.match(tables,/CREATE TABLE IF NOT EXISTS public.notifications/);
  assert.doesNotMatch(tables,/DROP|TRUNCATE|DELETE FROM/i);
  await db.exec(tables);
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    CREATE TABLE storage.buckets(id text,public boolean); INSERT INTO storage.buckets VALUES('pwm-wardless',false);
    CREATE TABLE storage.objects(bucket_id text,name text);
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT current_setting('test.jwt')::jsonb $$;
    INSERT INTO profiles(id,clerk_user_id,email,full_name,role) VALUES ('op','staff','staff@test','Staff','admin');
    INSERT INTO waste_categories(id,code,name) VALUES('cat-1','GEN','General');
    INSERT INTO collection_vehicles(id,vehicle_number,vehicle_type,capacity_kg) VALUES('van','T1','compactor',100);
  `);
  await db.exec(readFileSync('database/wardless.sql','utf8').replaceAll('REPLACE_CLERK_ISSUER','https://test.local').replaceAll('REPLACE_FRONTEND_ORIGIN','http://localhost:3000'));
  Object.assign(process.env,{WARDLESS:'true',SUPABASE_URL:'https://example.test',SUPABASE_ANON_KEY:'fixture',NODE_ENV:'test'});
  const claims=sub=>({sub,iss:'https://test.local',azp:'http://localhost:3000',sid:'sess',role:'authenticated',fva:[0,1]});
  setTokenVerifier(async sub=>claims(sub));
  t.after(resetTokenVerifier);
  const request=global.fetch;
  t.mock.method(global,'fetch',async(url,opts)=>{
    assert.equal(url.hostname,'example.test');
    if(url.pathname==='/rest/v1/waste_categories') return Response.json((await db.query('SELECT * FROM waste_categories')).rows);
    const sub=opts.headers.Authorization.slice(7);
    if(url.pathname.includes('/object/upload/sign/'))return Response.json({url:'/signed?token=test'});
    if(url.pathname.includes('/object/sign/'))return Response.json(JSON.parse(opts.body).paths.map(path=>({path,signedURL:'/object/sign/pwm-wardless/'+path+'?token=test'})));
    assert.equal(url.pathname,'/rest/v1/rpc/pwm_wardless_v1');
    const {action,payload}=JSON.parse(opts.body);
    await db.query("SELECT set_config('test.jwt',$1,false)",[JSON.stringify(claims(sub))]);
    try {
      const {rows}=await db.query('SELECT pwm_wardless_v1($1,$2) AS value',[action,JSON.stringify(payload)]);
      return Response.json(rows[0].value);
    } catch(e) {
      if(e.code==='42501')return new Response(null,{status:403});
      if(e.code==='23505')return new Response(null,{status:409});
      if(e.code==='22023')return new Response(null,{status:400});
      console.error(e.message,e.where,e.detail);throw e;
    }
  });
  const server=createServer().listen(0,'127.0.0.1');
  await new Promise(ok=>server.once('listening',ok));
  t.after(()=>server.close());
  process.env.FRONTEND_ORIGINS='http://127.0.0.1:'+server.address().port;
  const {default:app}=await import('../src/app.js');
  server.on('request',app);
  async function api(user,path,body,expected=200,method=body?'POST':'GET'){
    const res=await request('http://127.0.0.1:'+server.address().port+'/api/v1/'+path,{
      method,headers:{Authorization:'Bearer '+user,'Content-Type':'application/json'},body:JSON.stringify(body)});
    const j=await res.json();
    assert.equal(res.status,expected,path+' '+JSON.stringify(j).slice(0,140));
    return j.data;
  }
  if (process.env.PWM_BROWSER_TEST === 'true') {
    const { checkWardless } = await import('../qa/wardless.mjs');
    await checkWardless(server.address().port,db);
  }
  const sync=user=>api(user,'reports/sync-profile',{fullName:user});
  const owner=await sync('resident');
  assert.equal(owner.role,'citizen');
  assert.equal((await sync('resident')).id,owner.id);
  await sync('neighbor');await sync('staff');
  const board=(user='staff')=>api(user,'reports/board');
  const ticket=async(user,assignment_id)=>{
    const {path}=await api(user,'uploads/presigned-url',{file_size:120,file_type:'image/jpeg',folder:assignment_id?'evidence':'reports',assignment_id});
    assert.equal((await db.query('SELECT pwm_wardless.photo_allowed($1,true) AS allowed',[path])).rows[0].allowed,true);
    await db.query("INSERT INTO storage.objects VALUES('pwm-wardless',$1)",[path]);
    return path;
  };
  const payload={photo_url:await ticket('resident'),category_id:'cat-1',latitude:12,longitude:77,description:'Garbage',address_description:'Road',idempotency_key:'retry'};
  const report=await api('resident','reports',payload);
  assert.equal((await api('resident','reports',payload)).id,report.id);
  assert.equal((await api('resident','reports/check-duplicate',payload)).is_duplicate,true);
  assert.equal((await board('neighbor')).length,0);
  assert.equal((await board()).length,process.env.PWM_BROWSER_TEST === 'true' ? 2 : 1);
  assert.equal((await api('staff','assignments/options')).vehicles.length,1);
  const dispatch={report_id:report.id,driver_id:'op',vehicle_id:'van'};
  await api('resident','assignments',dispatch,403);
  const patch=(path,data={},code=200)=>api('staff',path,data,code,'PATCH');
  for(const verdict of ['reject','approve']){
    await api('staff','assignments',dispatch);
    const [{assignment_id:id}]=await board();
    await patch('assignments/'+id+'/start');
    await patch('assignments/'+id+'/complete',{},400);
    await patch('assignments/'+id+'/complete',{after_photo_url:await ticket('staff',id)});
    const [proof]=await board();
    assert.equal(proof.ui_state,'Proof uploaded');
    assert.match(proof.proof_photo_url,/object\/sign\/pwm-wardless\/evidence/);
    assert.match(proof.photo_url,/object\/sign\/pwm-wardless\/reports/);
    await patch('verification/'+proof.record_id+'/'+verdict,{reason:'review'});
    dispatch.rejected_record_id=proof.record_id;
  }
  assert.equal((await board('resident'))[0].status,'resolved');
  await api('resident','reports/'+report.id+'/feedback',{rating:5});
  assert.equal((await board())[0].rating,5);
  await api('resident','reports/'+report.id+'/reopen',{reason:'More waste'});
  assert.equal((await board())[0].status,'submitted');
  assert.ok((await api('resident','notifications')).unread_count>0);
  assert.equal((await db.query('SELECT rating FROM pwm_wardless.ratings')).rows[0].rating,5);
  assert.ok((await db.query("SELECT FROM pwm_wardless.history WHERE prior_row->>'status'='resolved'")).rows.length);
  assert.equal((await db.query('SELECT id FROM collection_records')).rows.length,2);
});
