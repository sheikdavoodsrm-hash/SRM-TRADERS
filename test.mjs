import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from './server.js';

test('serves clean storefront HTML and handles /api/chat', async () => {
  const server = createAppServer({ dbPath: ':memory:' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const htmlRes = await fetch(base);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('SRM TRADERS'));
    assert.ok(html.includes('DELIVERY LOCATION'));
    assert.ok(html.includes('Order history'));
    assert.ok(!html.includes('Cooking requests'));
    assert.ok(!html.includes('Instamart Terms of Use'));
    assert.ok(!html.includes('coming soon'));
    assert.ok(!html.includes('cdn.tailwindcss.com'));

    const chatRes = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        history: [{ role: 'user', parts: [{ text: 'turmeric price?' }] }],
        catalogMatches: [{ name: 'Turmeric Powder', weight: '200g', price: 72, mrp: 90, cat: 'spice' }],
        cart: []
      })
    });
    assert.equal(chatRes.status, 200);
    const chatJson = await chatRes.json();
    assert.match(chatJson.reply, /Turmeric Powder/);

    const badRes = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json'
    });
    assert.equal(badRes.status, 400);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('stores addresses and validated orders persistently in SQLite', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'srm-traders-test-'));
  const dbPath = path.join(tempDir, 'store.sqlite');
  let server;

  async function startServer() {
    server = createAppServer({ dbPath });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${server.address().port}`;
  }

  async function stopServer() {
    if (server) await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  }

  try {
    let base = await startServer();
    const addressRes = await fetch(`${base}/api/addresses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        label: 'Home',
        address: '12 Main Road, Kumbakonam',
        latitude: 10.96,
        longitude: 79.38
      })
    });
    assert.equal(addressRes.status, 201);

    const invalidOrder = await fetch(`${base}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '123', address: 'Home' })
    });
    assert.equal(invalidOrder.status, 400);

    const orderRes = await fetch(`${base}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876543210',
        address: '12 Main Road, Kumbakonam',
        label: 'Home',
        latitude: 10.96,
        longitude: 79.38,
        deliveryType: 'Standard (30 mins)',
        tip: 10,
        couponApplied: true,
        rememberAddress: true,
        items: [{ name: 'Turmeric Powder', weight: '200g', price: 75, mrp: 90, qty: 2 }]
      })
    });
    assert.equal(orderRes.status, 201);
    const { order } = await orderRes.json();
    assert.equal(order.subtotal, 150);
    assert.equal(order.total, 120);

    await stopServer();
    base = await startServer();
    const [addressesRes, ordersRes] = await Promise.all([
      fetch(`${base}/api/addresses`),
      fetch(`${base}/api/orders`)
    ]);
    const { addresses } = await addressesRes.json();
    const { orders } = await ordersRes.json();
    assert.equal(addresses.length, 1);
    assert.equal(addresses[0].address, '12 Main Road, Kumbakonam');
    assert.equal(orders.length, 1);
    assert.equal(orders[0].id, order.id);
    assert.equal(orders[0].items[0].name, 'Turmeric Powder');
  } finally {
    await stopServer();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
