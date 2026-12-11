import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright';
import { handler } from '../server/http.ts';
import { testDatabase, testEnv } from './fixture.ts';

const site = 'http://127.0.0.1:19359';
const fixture = await testDatabase();
const routes = ['health','readiness','config','services','contact','service-requests','careers/roles','careers/uploads','careers/applications'] as const;
const types: Record<string,string> = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.webp':'image/webp', '.svg':'image/svg+xml', '.jpg':'image/jpeg', '.mp4':'video/mp4' };
const server = createServer(async (req,res) => {
  try {
    const path = new URL(req.url || '/', site).pathname;
    const route = routes.find(candidate => '/api/v1/' + candidate === path);
    if (route) {
        const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const buffer = Buffer.concat(chunks);
      const headers = new Headers();
      for (const [name,value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name,value);
      const result = await handler(route, testEnv, fixture.transport)(new Request(site + path, {
        method: req.method, headers, body: req.method === 'POST' ? Uint8Array.from(buffer) : undefined
      }));
      res.writeHead(result.status, Object.fromEntries(result.headers));
      res.end(Buffer.from(await result.arrayBuffer()));
      return;
    }
    if (!/^\/(?:index\.html|submissions\.js|media\/[\w.-]+)?$/.test(path)) { res.writeHead(404).end(); return; }
    const file = resolve('public', path === '/' ? 'index.html' : path.slice(1));
    const content = await readFile(file);
    const type = types[extname(file)];
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (range && type === 'video/mp4') {
      const start = +range[1], end = range[2] ? Math.min(+range[2], content.length - 1) : content.length - 1;
      res.writeHead(206,{ 'Content-Type':type, 'Content-Range':'bytes '+start+'-'+end+'/'+content.length, 'Accept-Ranges':'bytes', 'Content-Length':end-start+1 });
      res.end(content.subarray(start,end+1));
      return;
    }
    res.writeHead(200, { 'Content-Type':type, 'Content-Length':content.length });
    res.end(content);
  } catch { res.writeHead(500).end(); }
});

let browser: Browser;
const runtimeErrors: string[] = [];
before(async () => {
  await new Promise<void>(resolve => server.listen(19359,'127.0.0.1',resolve));
  browser = await chromium.launch({ channel: process.env.SEPTA_CHROMIUM_CHANNEL || 'chrome' });
});
after(async () => {
  await browser?.close();
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
  await fixture.db.close();
  assert.deepEqual(runtimeErrors,[]);
});
async function pageFor(route: string, width = 1440) {
  const page = await browser.newPage({ viewport: { width, height:900 }, hasTouch:width<600, reducedMotion:'reduce' });
  page.on('pageerror', error => runtimeErrors.push(error.message));
  await page.exposeFunction('syntheticChallenge', (action: string) => {
    const token = randomUUID();
    fixture.tokens.set(token, action);
    return token;
  });
  await page.route('https://challenges.cloudflare.com/turnstile/**', request => request.fulfill({
    contentType:'application/javascript',
    body: 'window.turnstile={render:(_,opts)=>{ window.syntheticChallenge(opts.action).then(opts.callback);return 1;},remove:()=>{}}'
  }));
  await page.goto(site + (route === '/' ? '/' : '/#!' + route),{waitUntil:'domcontentloaded'});
  return page;
}
const status = (page: Page) => page.locator('main .form-status');
async function fillContact(page: Page) {
  await page.locator('#c-name').fill('Synthetic Contact');
  await page.locator('#c-email').fill('synthetic@example.com');
  await page.locator('#c-svc').selectOption('AI product development');
  await page.locator('#c-msg').fill('Synthetic browser test');
  await page.locator('input[name=consent]').check();
}
async function checkReceived(page: Page, prefix: string) {
  await page.waitForFunction(prefix => document.querySelector('.form-status')?.textContent?.includes('SEP-' + prefix + '-'), prefix);
  assert.match((await status(page).innerText()), /Submission received/);
}

test('Contact handles field errors, lost confirmation, and deduplicates retry', async () => {
  const page = await pageFor('/contact');
  try {
    const submit = page.locator('main form button[type=submit]');
    await submit.click();
    assert.match((await status(page).innerText()),/missing or invalid/);
    await fillContact(page);
    let requests = 0;
    await page.route('**/api/v1/contact',async route => {
      requests++;
      if(requests===1){
        const stored=await route.fetch();
        assert.equal(stored.status(),201);
        await route.abort('failed');
      }else await route.continue();
    });
    await page.locator('main form').evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); });
    await page.waitForFunction(() => document.querySelector('.form-status')?.textContent?.includes('retry'));
    assert.equal(await page.locator('#c-name').inputValue(),'Synthetic Contact');
    assert.equal(requests,1);
    await submit.click();
    await checkReceived(page,'CON');
    assert.equal(await page.locator('#c-name').inputValue(),'');
    assert.equal((await fixture.db.query('select * from public.contact_enquiries')).rows.length,1);
  } finally { await page.close(); }
});

test('Mobile request completes all five stages and stores only expiring choices as a draft', async () => {
  const page = await pageFor('/request',390);
  try {
    const chosen = page.locator('input[name=service]').first();
    await chosen.check({force:true});
    const next = page.locator('#rq-next');
    await next.click();
    await page.locator('#rq-problem').fill('Synthetic problem');
    await page.locator('#rq-desc').fill('Synthetic description');
    await next.click();
    await page.locator('#rq-budget').selectOption('Not sure yet');
    await next.click();
    await page.locator('#rq-full').fill('Synthetic Lead');
    await page.locator('#rq-email').fill('lead@example.com');
    await page.locator('input[name=consent]').check();
    await next.click();
    assert.match(await page.locator('#rq-where').innerText(),/Step 5/);
    const draft = await page.evaluate(() => sessionStorage.getItem('septa.request-draft.v2'));
    assert(draft?.includes('Not sure yet'));
    assert(!draft?.includes('Synthetic') && !draft?.includes('lead@example.com'));
    await page.locator('#rq-send').click();
    await checkReceived(page,'REQ');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('septa.request-draft.v2')),null);
    assert.equal((await fixture.db.query('select * from public.service_requests')).rows.length,1);
  } finally { await page.close(); }
});

test('Career submits with and without an optional synthetic CV', async () => {
  for (const cv of [false,true]) {
    const page = await pageFor('/careers',cv ? 390 : 1440);
    try {
      await page.locator('#a-name').fill('Synthetic Applicant');
      await page.locator('#a-email').fill('applicant@example.com');
      await page.locator('input[name=role]').first().check({force:true});
      await page.locator('#a-why').fill('Synthetic supporting note');
      if (cv) await page.locator('input[name=cv]').setInputFiles({name:'example.txt',mimeType:'text/plain',buffer:Buffer.from('Synthetic CV')});
      await page.locator('input[name=consent]').check();
      await page.locator('main form button[type=submit]').click();
      await checkReceived(page,'APP');
    } finally { await page.close(); }
  }
  assert.equal((await fixture.db.query('select * from public.career_applications')).rows.length,2);
  assert.equal(fixture.objects.size,1);
});

test('Homepage and navigation preserve the approved responsive features', async () => {
  for (const width of [1440,820,390]) {
    const page = await pageFor('/',width);
    try {
      assert.equal(await page.locator('.scroll-cue').count(),0);
      assert.equal(await page.locator('.progress').count(),1);
      assert.equal(await page.locator('.cursor,.cursor-ring').count(),2);
      assert.equal(await page.locator('.adv-press').count(),6);
      assert.equal(await page.locator('.playlist .chap').count(),1);
      assert.equal(await page.locator('.foot-services').isVisible(),width>640);
      if(width<=1080){
        await page.locator('.burger').click();
        await page.locator('.mobile-services-toggle').click();
        assert.equal(await page.locator('.mobile-services-toggle').getAttribute('aria-expanded'),'true');
        assert.equal(await page.locator('#mobile-services a').count(),6);
        await page.keyboard.press('Escape');
      }
    } finally { await page.close(); }
  }
});
