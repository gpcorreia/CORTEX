import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { openPageEditor, stepEditorUrl } from '../backend/services/funnelishEditor.js';

for (const multiple of [false, true]) test(`editor uses official popup handshake and exact variant (${multiple ? 'multiple' : 'single'})`, async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const row = (id: number) => `<div class="variant-row"><img src="data:image/png,preview%3D${id}%26"><span class="variant-row__title" onclick="document.querySelector('[role=dialog]').hidden=false">Variant ${id}</span></div>`;
    await context.route('https://app.funnelish.com/**', r => r.fulfill({ contentType: 'text/html', body: `
      <button data-testid="step-header-edit" onclick="edit(${multiple ? 2 : 1})">Edit page</button>
      ${multiple ? row(2) : ''}${row(1)}
      <div role="dialog" hidden><button onclick="edit(1)">Edit page</button></div>
      <script>function edit(id){ const p=window.open('https://editor.v2.funnelish.com/?mode=funnel_page&funnel=10&step=20&page='+id);setTimeout(()=>p.postMessage('ready','*'),100); }</script>` }));
    await context.route('https://editor.v2.funnelish.com/**', r => r.fulfill({ contentType: 'text/html', body: `<script>addEventListener('message',()=>{history.replaceState(null,'',location.href+'&sessionId=local-test');document.body.textContent='Native editor';});</script>` }));
    const editor = await openPageEditor(page, { funnelId: 10, stepId: 20, pageId: 1 });
    assert.notEqual(editor, page);
    assert.equal(new URL(editor.url()).searchParams.get('page'), '1');
    assert.equal(await editor.locator('body').innerText(), 'Native editor');
    assert.equal(page.url(), stepEditorUrl(10, 20));
    assert.ok(!stepEditorUrl(10, 20).includes('sessionId'));
  } finally { await browser.close(); }
});

test('editor handles noopener tabs and rejects a different page before any save', async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const context = await browser.newContext();
    await context.route('https://app.funnelish.com/**', r => r.fulfill({ contentType: 'text/html', body: `<div class="variant-row">Variant</div><button data-testid="step-header-edit" onclick="window.open('https://editor.v2.funnelish.com/?mode=funnel_page&funnel=10&step=20&page=999&sessionId=fake','_blank','noopener')">Edit page</button>` }));
    await context.route('https://editor.v2.funnelish.com/**', r => r.fulfill({ contentType: 'text/html', body: 'Wrong page' }));
    const page = await context.newPage();
    await assert.rejects(openPageEditor(page, { funnelId: 10, stepId: 20, pageId: 1 }), /não corresponde/);
    assert.equal(context.pages().length, 1);
  } finally { await browser.close(); }
});

test('a variant at 0% is hidden by the Active filter: it is found under All, never swapped for the visible one', async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const context = await browser.newContext();
    const row = (id: number) => `<div class="variant-row"><img src="data:image/png,preview%3D${id}%26"><span class="variant-row__title" onclick="chosen=${id};document.querySelector('[role=dialog]').hidden=false">Variant ${id}</span></div>`;
    await context.route('https://app.funnelish.com/**', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: `
      <button data-testid="step-header-edit" onclick="edit(1)">Edit page</button>
      <button onclick="document.body.insertAdjacentHTML('beforeend', inactive)">All · 2</button><button>Active · 1</button>
      ${row(1)}<div role="dialog" hidden><button onclick="edit(chosen)">Edit page</button></div>
      <script>var chosen=0, inactive=${JSON.stringify(row(2))};function edit(id){window.open('https://editor.v2.funnelish.com/?mode=funnel_page&funnel=10&step=20&sessionId=test&page='+id)}</script>` }));
    await context.route('https://editor.v2.funnelish.com/**', r => r.fulfill({ contentType: 'text/html', body: 'Native editor' }));
    for (const pageId of [2, 1]) {
      const page = await context.newPage();
      const editor = await openPageEditor(page, { funnelId: 10, stepId: 20, pageId });
      assert.equal(new URL(editor.url()).searchParams.get('page'), String(pageId));
      await editor.close(); await page.close();
    }
  } finally { await browser.close(); }
});
