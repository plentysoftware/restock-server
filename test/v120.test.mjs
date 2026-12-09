// 1.2.0: Plenty Connect runs this server's own code inside it (its vendor/restock). What it needed is here now, so
// it no longer patches it: the request handler for its own web server, and an in-process caller (`host`) for an admin
// Plenty Connect has already checked. A request from outside can never be that caller.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { house } from './helpers.mjs';

/** Calls the API in-process, as Plenty Connect's src/restock.mjs does. */
async function inProcess(t, method, path, body = null) {
  const bytes = body ? Buffer.from(JSON.stringify(body)) : Buffer.alloc(0);
  const req = Readable.from(bytes.length ? [bytes] : []);
  Object.assign(req, { method, url: path, headers: { 'content-type': 'application/json', 'content-length': String(bytes.length), host: 'localhost' }, socket: { remoteAddress: '127.0.0.1' } });
  const got = { status: 0, body: Buffer.alloc(0) };
  const res = { cookies: [], headersSent: false, setHeader() {}, on() {}, writeHead(st) { got.status = st; this.headersSent = true; }, end(d) { if (d) got.body = Buffer.from(d); } };
  await t.v3.v3.api(req, res, '127.0.0.1', new URL(path, 'http://x'), { by: 'connect' });
  return { status: got.status, body: got.body.length ? JSON.parse(got.body.toString('utf8')) : {} };
}

describe('1.2.0: inside Plenty Connect', () => {
  test('the server hands out its request handler and the API for an in-process host', async () => {
    const t = await house();
    assert.equal(typeof t.handle, 'function');
    assert.equal(typeof t.v3.v3.api, 'function');
    assert.equal(typeof t.v3.v3.makeBackup, 'function');
  });
  test('a host that already checked who is asking reads the settings plainly, with no passphrase or yes', async () => {
    const t = await house();
    const r = await inProcess(t, 'GET', '/api/v3/settings');
    assert.equal(r.status, 200);
    assert.equal(typeof r.body.name, 'string');
  });
  test('nothing from outside can be the host: the same request over HTTP still needs signing in', async () => {
    const t = await house();
    const r = await fetch(t.base + '/api/v3/settings', { headers: { 'X-Restock-Host': 'connect', Host: 'localhost' } });
    assert.equal(r.status, 401);
  });
});
