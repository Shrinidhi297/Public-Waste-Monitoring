import sharp from 'sharp';
import { before, after } from 'node:test';
const original = global.fetch;
before(() => {
  process.env.SUPABASE_URL = 'https://storage.test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture';
  process.env.SUPABASE_STORAGE_BUCKET = 'waste-photos';
  global.fetch = async (url, options) => {
    if (!String(url).startsWith('https://storage.test/')) return original(url, options);
    if (String(url).includes('/upload/sign/')) return Response.json({ url: url + '?token=test' });
    if (String(url).includes('/authenticated/'))
      return new Response(await sharp({create:{width:2,height:2,channels:3,background:'white'}}).jpeg().toBuffer(), {
        headers: { 'content-type': 'image/jpeg' },
      });
    throw Error('Unexpected storage route');
  };
});
after(() => {
  global.fetch = original;
});
