// 1.3.0: last week's specials don't count once the shop's sale week has changed (src/v3/stale.mjs), the same
// rule as Restock's staleSpecials.ts: Coles and Woolworths from Wednesday's 4 am check, Aldi after 7 days.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { freshRow, specialStillGood, specialsCountFrom } from '../src/v3/stale.mjs';

const BNE = 'Australia/Brisbane';
const SYD = 'Australia/Sydney';
const at = (s) => Date.parse(s);
const TUE_EVENING = at('2026-12-08T20:00:00+10:00');
const WED_3AM = at('2026-12-09T03:00:00+10:00');
const WED_5AM = at('2026-12-09T05:00:00+10:00');

describe('the sale week', () => {
  test('Coles and Woolworths: last week’s special counts until 4 am Wednesday', () => {
    assert.equal(specialStillGood('coles', TUE_EVENING, WED_3AM, BNE), true);
    assert.equal(specialStillGood('woolworths', TUE_EVENING, WED_5AM, BNE), false);
    const found = at('2026-12-09T04:10:00+10:00');
    assert.equal(specialStillGood('woolworths', found, at('2026-12-16T03:59:00+10:00'), BNE), true);
    assert.equal(specialStillGood('woolworths', found, at('2026-12-16T04:00:00+10:00'), BNE), false);
  });
  test('Aldi: 7 days from when it was found', () => {
    const sat = at('2026-12-05T08:00:00+10:00');
    assert.equal(specialStillGood('aldi', sat, at('2026-12-12T07:59:00+10:00'), BNE), true);
    assert.equal(specialStillGood('aldi', sat, at('2026-12-12T08:01:00+10:00'), BNE), false);
  });
  test('daylight saving: the server’s zone, Sydney’s Wednesday starts an hour earlier than Brisbane’s', () => {
    const now = at('2026-12-08T17:30:00Z');
    assert.equal(specialStillGood('woolworths', at('2026-12-08T09:00:00Z'), now, SYD), false);
    assert.equal(specialStillGood('woolworths', at('2026-12-08T09:00:00Z'), now, BNE), true);
    assert.equal(specialsCountFrom('coles', at('2026-12-10T00:00:00Z'), SYD), at('2026-12-08T13:00:00Z'));
  });
  test('other shops have no rule here', () => {
    assert.equal(specialsCountFrom('costco', WED_5AM, BNE), null);
  });
});

describe('the row that counts', () => {
  const row = { date: '2026-12-02T04:00:00+10:00', price: 1.5, was_price: 2.5, is_special: 1, member_only: 0, promo: 'Save $1' };
  test('last week’s special: its full price, never a special', () => {
    assert.deepEqual(freshRow(row, 'woolworths', WED_5AM, BNE), { ...row, price: 2.5, was_price: null, is_special: 0, member_only: 0, hidSpecial: true });
  });
  test('without a "was" price, the full price before it; with none, nothing', () => {
    const noWas = { ...row, was_price: null };
    assert.equal(freshRow(noWas, 'coles', WED_5AM, BNE, () => 2.4).price, 2.4);
    assert.equal(freshRow(noWas, 'coles', WED_5AM, BNE, () => null), null);
  });
  test('this week’s special and plain prices are left alone', () => {
    const fresh = { ...row, date: '2026-12-09T04:05:00+10:00' };
    assert.equal(freshRow(fresh, 'woolworths', WED_5AM, BNE), fresh);
    const plain = { date: '2026-10-01T00:00:00Z', price: 2.5, was_price: null, is_special: 0, member_only: 0 };
    assert.equal(freshRow(plain, 'woolworths', WED_5AM, BNE), plain);
  });
});

import { house, addPhone, ent, item, line, rows, SHARE_ALL } from './helpers.mjs';

describe('what a ticked line cost', () => {
  test('a special from an earlier sale week counts at its full price', async () => {
    const t = await house();
    const a = await addPhone(t, 'A');
    const DAY = 86_400_000;
    let n = Date.now();
    const st = () => ++n;
    const iso = (d) => new Date(Date.now() - d * DAY).toISOString();
    const price = (pid, d, p, more = {}) => ent('prices', `${pid}|${iso(d)}`, st(), 'x', { product_id: pid, date: iso(d), price: p, source: 'check', ...more });
    const r = await a.putOwn(
      a.file(
        [
          ent('products', 'p1', st(), 'x', { id: 'p1', chain: 'coles', name: 'Bread', created_at: 'x' }),
          ent('items', 'i-bread', st(), 'x', { ...item('i-bread', 'pantry', 'Bread'), usual_product_id: 'p1' }),
          price('p1', 20, 2.5),
          // 8 days ago is always before this sale week (it starts at most 7 days and 4 hours ago)
          price('p1', 8, 1.5, { is_special: 1, was_price: 2.5 }),
          ent('list_entries', 'l1', st(), 'x', line('l1', 'Bread', { item_id: 'i-bread', chain: 'coles', checked: 1, checked_at: Date.now() - 60_000 })),
        ].map((e) => ({ ...e, device: a.device })),
        { shares: SHARE_ALL },
      ),
    );
    assert.equal(r.status, 200, JSON.stringify(r.body));
    t.settle();
    const s = rows(t, "SELECT price, special FROM srv_spend WHERE entry_id = 'l1'");
    assert.deepEqual(s.map((x) => [x.price, x.special]), [[2.5, 0]]);
    await t.close?.();
  });
});
