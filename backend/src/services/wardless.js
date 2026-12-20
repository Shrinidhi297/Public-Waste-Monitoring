import {randomUUID} from 'node:crypto';

export const wardless = () => process.env.WARDLESS === 'true';
const fail = (statusCode,message) => { throw Object.assign(Error(message),{statusCode}); };
const bucket = 'pwm-wardless';
async function call(token, path, data) {
  const base = new URL(process.env.SUPABASE_URL);
  if (base.protocol !== 'https:' || !process.env.SUPABASE_ANON_KEY) fail(503,'Invalid project configuration.');
  const response = await fetch(new URL(path,base), {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(15000),
    headers:{apikey:process.env.SUPABASE_ANON_KEY, ...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},
    body:JSON.stringify(data),
  });
  if (response.ok) return response.json();
  if (response.status === 429) fail(429,'Try again in a minute.');
  if (response.status === 401) fail(401,'Supabase did not accept this Clerk session.');
  if (response.status === 403) fail(403,'Access denied by the project.');
  if (response.status === 409) fail(409,'The record changed. Refresh and retry.');
  if (response.status === 400) fail(400,'Check the submitted details or upload the photo again.');
  throw Object.assign(Error('Unavailable'),{code:'WARDLESS_UNAVAILABLE'});
}
export function guestReceipt(payload) {
  return call(null,'/rest/v1/rpc/pwm_guest_report_v1',{payload});
}
export function rpc(token,action,payload={}) {
  return call(token,'/rest/v1/rpc/pwm_wardless_v1',{action,payload});
}
export async function wardlessReady() {
  try { return await rpc(null,'health') === true; }
  catch { return false; }
}
async function ticket(req) {
  const {file_type,file_size,folder,assignment_id}=req.body;
  const ext=new Map([['image/png','png'],['image/jpeg','jpg'],['image/webp','webp']]).get(file_type);
  if (!ext || !Number.isInteger(file_size) || file_size<1 || file_size>5242880) fail(400,'Choose a JPEG, PNG or WebP up to 5 MB.');
  if (folder==='evidence' && (req.user.role!=='admin'|| !/^[\w-]+$/.test(assignment_id||''))) fail(403,'Invalid collection.');
  if (!['reports','evidence'].includes(folder)) fail(400,'Invalid folder.');
  const path=[folder,req.user.id,...(folder==='evidence'?[assignment_id]:[]),randomUUID()+'.'+ext].join('/');
  const route='/storage/v1/object/upload/sign/'+bucket+'/'+path;
  const {url}=await call(req.sessionToken,route,{});
  const upload=new URL(route, process.env.SUPABASE_URL);
  upload.search=new URL(url,upload).search;
  return {path,upload_url:upload.href};
}
async function photos(token,rows) {
  const base = new URL(process.env.SUPABASE_URL);
  const fields=['photo_url','proof_photo_url'];
  const paths=[...new Set(rows.flatMap(row=>fields.map(k=>row[k])).filter(p=>/^(reports|evidence)\/[\w/-]+\.(jpg|webp|png)$/.test(p)))];
  const links = new Map();
  for(let i=0;i<paths.length;i+=100) {
    const batch=await call(token,'/storage/v1/object/sign/'+bucket,{paths:paths.slice(i,i+100),expiresIn:900}).catch(()=>[]);
    for(const item of batch) if(item.signedURL) links.set(item.path,base.origin+'/storage/v1'+item.signedURL);
  }
  for(const row of rows) for(const field of fields) {
    const path=row[field];
    if(!path) continue;
    if(field==='photo_url' && row.reporter_id===null && path.startsWith('data:image/jpeg;base64,')) continue;
    if(path.startsWith(base.origin+'/storage/v1/object/public/waste-photos/')) continue;
    row[field]=links.get(path)||null;
    if(!row[field])row.media_unavailable=true;
  }
}
export async function wardlessRoutes(req,res,next) {
  if(!wardless()) return next();
  if(req.method==='GET' && req.path==='/categories') return next();
  if(req.method==='GET' && req.path==='/wards') return res.json({status:'success',data:[]});
  if(!req.sessionToken) return res.sendStatus(401);
  const action=req.method+' '+req.path;
  let data;
  if(action==='POST /uploads/presigned-url') data=await ticket(req);
  else if(action==='GET /session') data={id:req.user.id,role:req.user.role};
  else if(action==='GET /reports/export/csv') {
    const {sanitizeCsvField}=await import('../controllers/reports.js');
    const rows=await rpc(req.sessionToken,'GET /reports/board');
    const keys=['report_number','status','category_name','priority','created_at','address_description'];
    const lines=rows.filter(r=>(!req.query.date_from||r.created_at.slice(0,10)>=req.query.date_from)&&(!req.query.date_to||r.created_at.slice(0,10)<=req.query.date_to))
      .map(r=>keys.map(k=>sanitizeCsvField(r[k])).join(','));
    return res.type('text/csv').send([keys.join(','),...lines].join('\r\n'));
  } else {
    data=await rpc(req.sessionToken,action,req.body||{});
    if(action==='GET /reports/board') await photos(req.sessionToken,data);
  }
  res.json({status:'success',data});
}
