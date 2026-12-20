import { portalBundle } from './cases.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

export async function checkWardless(port, db) {
  const origin = 'http://127.0.0.1:' + port;
  const js = await portalBundle(origin, true);
  const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL || 'chrome'});
  try {
    const photo = await sharp({create:{width:10,height:10,channels:3,background:'green'}}).jpeg().toBuffer();
    const open = async user => {
      const page = await browser.newPage({geolocation:{latitude:12,longitude:77},permissions:['geolocation']});
      page.setDefaultTimeout(9000);
      page.on('dialog',dialog=>dialog.accept());
      page.on('pageerror',e=>console.error(e.message));
      await page.route('**/*', async route=>{
        const req=route.request(), url=new URL(req.url());
        if(url.origin===origin) {
          if(url.pathname.startsWith('/api/'))return route.continue();
          return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});
        }
        if(url.hostname==='nominatim.openstreetmap.org')return route.fulfill({json:{address:{road:'Test Road'},display_name:'Test Road'}});
        if(url.hostname==='example.test' && req.method()==='PUT'){
          await db.query("INSERT INTO storage.objects VALUES('pwm-wardless',$1)",[url.pathname.split('pwm-wardless/')[1]]);
          return route.fulfill({json:{}});
        }
        return route.abort();
      });
      await page.goto(origin+'/'+user);
      await page.addScriptTag({content:js});
      await page.waitForFunction(()=>!!window.profile);
      return page;
    };
    const citizen=await open('browser_user');
    await citizen.getByText('Detect My Location').first().click();
    await citizen.waitForFunction(()=>document.querySelector('#addressInput')?.value);
    assert.equal(await citizen.getByLabel('Ward',{exact:true}).count(),0);
    await citizen.locator('select').first().selectOption('cat-1');
    await citizen.locator('input[type=file]').first().setInputFiles({name:'report.jpg',mimeType:'image/jpeg',buffer:photo});
    const submitted=citizen.waitForResponse(r=>r.url().endsWith('/api/v1/reports') && r.request().method()==='POST');
    await citizen.locator('button[type=submit]').first().click();
    const response=await submitted;
    assert.ok(!('ward_id' in response.request().postDataJSON()));
    assert.equal(response.status(),200);
    const {data}=await response.json();
    await citizen.close();
    const admin=await open('staff');
    await admin.getByText(data.report_number,{exact:true}).last().waitFor();
    assert.equal(await admin.getByLabel('Ward',{exact:true}).count(),0);
  } finally {await browser.close();}
}
