import { test } from 'node:test';
import assert from 'node:assert/strict';
import { funnelishApi } from '../backend/services/funnelishApi.js';

test('Funnelish reads retry transient transport errors and gateway failures with a finite limit', async () => {
 let calls=0;
 const api=funnelishApi('test-token', (async (_url, init) => {
  assert.equal(init?.method,'GET');
  assert.ok(init?.signal);
  calls++;
  if(calls===1) throw new TypeError('fetch failed');
  if(calls===2) return new Response('',{status:503});
  return Response.json({last_revision_id:'stored-revision'});
 }) as typeof fetch);
 assert.deepEqual(await api.get('/wfunnels/1/pages'),{last_revision_id:'stored-revision'});
 assert.equal(calls,3);
});

test('Funnelish reports the failed endpoint and transport cause without leaking credentials', async () => {
 let calls=0;
 const api=funnelishApi('secret-token', (async () => {
  calls++;
  throw new TypeError('fetch failed',{cause:{code:'ECONNRESET'}});
 }) as typeof fetch);
 await assert.rejects(api.get('/wfunnels/1/pages'),error => {
  assert.match((error as Error).message,/GET \/wfunnels\/1\/pages.*ECONNRESET.*3 tentativas/);
  assert.ok(!(error as Error).message.includes('secret-token'));
  return true;
 });
 assert.equal(calls,3);
});

test('Funnelish does not retry writes or authentication failures', async () => {
 let writes=0;
 const api=funnelishApi('test-token', (async () => {writes++;throw new TypeError('fetch failed');}) as typeof fetch);
 await assert.rejects(api.post('/wfunnels/1/revisions',{}),/POST.*não repetido/);
 assert.equal(writes,1);
 let reads=0;
 const auth=funnelishApi('test-token',(async () => {reads++;return new Response('',{status:401});}) as typeof fetch);
 await assert.rejects(auth.get('/wfunnels/1/pages'),/HTTP 401/);
 assert.equal(reads,1);
});
