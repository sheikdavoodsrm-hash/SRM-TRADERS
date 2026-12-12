import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML_PATH = path.join(__dirname, 'index.html');
const ENV_PATH = path.join(__dirname, '.env');
const MAX_BODY_BYTES = 64 * 1024;

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const raw of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

loadEnv(ENV_PATH);

const SYSTEM_INSTRUCTION = `You are a friendly, concise customer support chatbot for SRM TRADERS (Kumbakonam, Tamil Nadu).
Keep replies brief (2-4 sentences) and helpful.
- Products: Spices, pulses/dals, heritage & regular rice, flours, millets, dry fruits, and cold-pressed/refined oils.
- Delivery: Across Kumbakonam in 15-30 minutes.
- Coupons: FLAT20 gives ₹20 off on orders ₹150+, plus ₹20 Free Cash on checkout.
- Support Hours: Mon-Fri 9 AM to 6 PM, or 24/7 via this chat.
- Contact / WhatsApp Orders: +91 63821 43440.`;

function localAssistantReply(userText, catalogMatches = [], cart = []) {
  const q = String(userText || '').toLowerCase();

  if (/\b(hi|hello|hey|vanakkam)\b/.test(q)) {
    return 'Vanakkam! Welcome to SRM TRADERS. Ask me about our spices, dals, rice, oils, delivery times, or your cart!';
  }
  if (/(cart|total|checkout|order summary|my items)/.test(q)) {
    if (!cart.length) return 'Your cart is currently empty. Tap + on any product card to add items, then open Cart to checkout via WhatsApp.';
    const total = cart.reduce((s, i) => s + Number(i.price || 0) * Number(i.qty || 1), 0);
    const items = cart.slice(0, 4).map(i => `${i.name} (${i.weight}) x${i.qty}`).join(', ');
    return `You have ${cart.length} item type(s) in your cart (${items}${cart.length > 4 ? ', ...' : ''}) totaling ₹${total}. Apply FLAT20 at checkout if subtotal is ₹150+!`;
  }
  if (/(track|status|where is my order|confirm)/.test(q)) {
    return 'Orders are confirmed and tracked directly on WhatsApp at +91 63821 43440. Share your phone number at checkout to send your order summary instantly.';
  }
  if (/(deliver|time|kumbakonam|shipping|fast|15 min)/.test(q)) {
    return 'We deliver across Kumbakonam (Thanjavur Main Road & surrounding areas) in 15–30 minutes. You can choose Standard or Express 15-Min delivery at checkout.';
  }
  if (/(coupon|discount|offer|flat20|cash|save)/.test(q)) {
    return 'You get ₹20 Free Cash automatically at checkout, plus code FLAT20 for an extra ₹20 off on orders worth ₹150 or more!';
  }
  if (/(contact|phone|whatsapp|call|support|hours)/.test(q)) {
    return 'Reach SRM TRADERS on WhatsApp or phone at +91 63821 43440 (Mon–Fri, 9 AM – 6 PM, or 24/7 in this chat).';
  }
  if (catalogMatches.length > 0) {
    const list = catalogMatches.slice(0, 4).map(p => `${p.name} (${p.weight}) at ₹${p.price}`).join('; ');
    return `Here are top matches from our catalog: ${list}. Tap any item or use the search bar to add it to your cart!`;
  }
  if (/(spice|masala|chilli|turmeric|pepper|jeera|cumin)/.test(q)) {
    return 'We stock whole & ground spices including Mustard Seeds, Fenugreek, Black Pepper, Erode Turmeric, Kashmiri Chilli, and Madras Sambar Powder. Use the Spices tab to browse all options!';
  }
  if (/(dal|pulse|lentil|toor|urad|moong|chana)/.test(q)) {
    return 'Our Dals section includes Toor Dal, Gota Urad Dal, Moong Dal, Chana Dal, Rajma, and Horse Gram in 500g to 5kg packs.';
  }
  if (/(rice|grain|millet|atta|flour|coffee|tea)/.test(q)) {
    return 'We carry Ponni, Idli, Basmati, Seeraga Samba, heritage red/black rice, millets, flours, and Kumbakonam Filter Coffee.';
  }
  if (/(oil|ghee|honey|groundnut|sesame|coconut)/.test(q)) {
    return 'Our Oils section features wood-pressed groundnut, sesame & virgin coconut oils, A2 Bilona cow ghee, and wild forest honey.';
  }
  return 'I can help with SRM TRADERS products (spices, dals, rice, oils), prices, Kumbakonam 15–30 min delivery, coupons (FLAT20), or your cart. Try asking for a specific item like "turmeric" or "groundnut oil"!';
}

async function callGemini(history, catalogMatches, cart) {
  const apiKey = process.env.GEMINI_API_KEY;
  const contextNote = [
    catalogMatches.length ? `Matching catalog items: ${JSON.stringify(catalogMatches.slice(0, 6))}` : '',
    cart.length ? `Current customer cart: ${JSON.stringify(cart)}` : ''
  ].filter(Boolean).join('\n');

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: history,
      systemInstruction: { parts: [{ text: contextNote ? `${SYSTEM_INSTRUCTION}\n\n${contextNote}` : SYSTEM_INSTRUCTION }] }
    })
  });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Empty Gemini response');
  return text;
}

async function callOpenAICompatible(history, catalogMatches, cart) {
  const baseUrl = (process.env.OPENAI_BASE_URL || 'http://localhost:20128/v1').replace(/\/+$/, '');
  const apiKey = process.env.OPENAI_API_KEY || 'no-key';
  const model = process.env.OPENAI_MODEL || 'auto';
  const contextNote = [
    catalogMatches.length ? `Matching catalog items: ${JSON.stringify(catalogMatches.slice(0, 6))}` : '',
    cart.length ? `Current customer cart: ${JSON.stringify(cart)}` : ''
  ].filter(Boolean).join('\n');

  const messages = [
    { role: 'system', content: contextNote ? `${SYSTEM_INSTRUCTION}\n\n${contextNote}` : SYSTEM_INSTRUCTION },
    ...history.map(m => ({
      role: m.role === 'model' ? 'assistant' : 'user',
      content: m.parts?.map(p => p.text).join('\n') || ''
    }))
  ];

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({ model, messages })
  });
  if (!res.ok) throw new Error(`OpenAI-compat HTTP ${res.status}`);
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('Empty OpenAI-compat response');
  return text;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function createStore(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS addresses (
      id INTEGER PRIMARY KEY,
      label TEXT NOT NULL,
      address TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(label, address)
    );
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL,
      address_id INTEGER REFERENCES addresses(id) ON DELETE SET NULL,
      address TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      delivery_type TEXT NOT NULL,
      tip INTEGER NOT NULL,
      coupon_applied INTEGER NOT NULL,
      gift_pack INTEGER NOT NULL,
      note TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal INTEGER NOT NULL,
      total INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  return db;
}

function validateCoordinates(body) {
  const hasLatitude = body.latitude !== undefined && body.latitude !== null && body.latitude !== '';
  const hasLongitude = body.longitude !== undefined && body.longitude !== null && body.longitude !== '';
  if (hasLatitude !== hasLongitude) throw Object.assign(new Error('Both GPS coordinates are required'), { status: 400 });
  if (!hasLatitude) return { latitude: null, longitude: null };

  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw Object.assign(new Error('Invalid GPS coordinates'), { status: 400 });
  }
  return { latitude, longitude };
}

function validateAddress(body) {
  const address = typeof body.address === 'string' ? body.address.trim() : '';
  const label = typeof body.label === 'string' ? body.label.trim().slice(0, 40) : '';
  if (!address || address.length > 300) {
    throw Object.assign(new Error('Address is required and must be 300 characters or fewer'), { status: 400 });
  }
  return { address, label: label || 'Home', ...validateCoordinates(body) };
}

function saveAddress(db, { address, label, latitude, longitude }) {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO addresses (label, address, latitude, longitude, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(label, address) DO UPDATE SET
      latitude = excluded.latitude,
      longitude = excluded.longitude,
      updated_at = excluded.updated_at
  `).run(label, address, latitude, longitude, now, now);
  return db.prepare('SELECT * FROM addresses WHERE label = ? AND address = ?').get(label, address);
}

function normalizeOrder(body) {
  const phone = typeof body.phone === 'string' ? body.phone.replace(/\D/g, '') : '';
  if (!/^\d{10}$/.test(phone)) throw Object.assign(new Error('Enter a valid 10-digit phone number'), { status: 400 });

  const { address, label, latitude, longitude } = validateAddress(body);
  const deliveryTypes = ['Standard (30 mins)', 'Bolt Express (15 mins)'];
  if (!deliveryTypes.includes(body.deliveryType)) {
    throw Object.assign(new Error('Invalid delivery type'), { status: 400 });
  }
  const tip = Number(body.tip);
  if (![0, 10, 20, 30].includes(tip)) throw Object.assign(new Error('Invalid delivery tip'), { status: 400 });
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 100) {
    throw Object.assign(new Error('Order must contain between 1 and 100 items'), { status: 400 });
  }

  const items = body.items.map(item => {
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 120) : '';
    const weight = typeof item.weight === 'string' ? item.weight.trim().slice(0, 40) : '';
    const price = Number(item.price);
    const mrp = Number(item.mrp);
    const qty = Number(item.qty);
    if (!name || !weight || !Number.isSafeInteger(price) || price < 0 ||
        !Number.isSafeInteger(mrp) || mrp < price || !Number.isInteger(qty) || qty < 1 || qty > 999) {
      throw Object.assign(new Error('Invalid order item'), { status: 400 });
    }
    return { name, weight, price, mrp, qty };
  });

  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  if (!Number.isSafeInteger(subtotal)) throw Object.assign(new Error('Order total is too large'), { status: 400 });
  const couponApplied = Boolean(body.couponApplied) && subtotal >= 150;
  const freeCash = subtotal > 20 ? 20 : 0;
  const couponDiscount = couponApplied ? 20 : 0;
  const total = Math.max(0, subtotal - freeCash - couponDiscount + tip);
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';

  return {
    id: randomUUID(),
    phone,
    address,
    label,
    latitude,
    longitude,
    deliveryType: body.deliveryType,
    tip,
    couponApplied,
    giftPack: Boolean(body.giftPack),
    note,
    items,
    subtotal,
    total,
    rememberAddress: Boolean(body.rememberAddress),
    createdAt: new Date().toISOString()
  };
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

export function createAppServer({ dbPath = process.env.DB_PATH || path.join(__dirname, 'data', 'srm-traders.sqlite') } = {}) {
  const db = createStore(dbPath);
  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://localhost');

    if (req.method === 'GET' && (reqUrl.pathname === '/' || reqUrl.pathname === '/index.html')) {
      const html = fs.readFileSync(HTML_PATH, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/healthz') {
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/addresses') {
      const addresses = db.prepare('SELECT id, label, address, latitude, longitude, updated_at AS updatedAt FROM addresses ORDER BY updated_at DESC').all();
      sendJson(res, 200, { addresses });
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/addresses') {
      try {
        const address = validateAddress(await readJsonBody(req));
        const saved = saveAddress(db, address);
        sendJson(res, 201, { address: saved });
      } catch (err) {
        sendJson(res, err.status || 500, { error: err.message || 'Could not save address' });
      }
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/orders') {
      const limitValue = Number(reqUrl.searchParams.get('limit') || 10);
      const limit = Number.isInteger(limitValue) ? Math.min(50, Math.max(1, limitValue)) : 10;
      const rows = db.prepare(`
        SELECT id, phone, address, latitude, longitude, delivery_type AS deliveryType,
          tip, coupon_applied AS couponApplied, gift_pack AS giftPack, note,
          items_json AS itemsJson, subtotal, total, created_at AS createdAt
        FROM orders ORDER BY created_at DESC LIMIT ?
      `).all(limit);
      sendJson(res, 200, {
        orders: rows.map(row => ({
          ...row,
          couponApplied: Boolean(row.couponApplied),
          giftPack: Boolean(row.giftPack),
          items: JSON.parse(row.itemsJson)
        }))
      });
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/orders') {
      try {
        const order = normalizeOrder(await readJsonBody(req));
        db.exec('BEGIN');
        try {
          const address = order.rememberAddress ? saveAddress(db, order) : null;
          db.prepare(`
            INSERT INTO orders (
              id, phone, address_id, address, latitude, longitude, delivery_type,
              tip, coupon_applied, gift_pack, note, items_json, subtotal, total, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            order.id, order.phone, address?.id ?? null, order.address, order.latitude, order.longitude,
            order.deliveryType, order.tip, Number(order.couponApplied), Number(order.giftPack),
            order.note, JSON.stringify(order.items), order.subtotal, order.total, order.createdAt
          );
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
        sendJson(res, 201, { order: { ...order, rememberAddress: undefined } });
      } catch (err) {
        sendJson(res, err.status || 500, { error: err.message || 'Could not save order' });
      }
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/chat') {
      try {
        const body = await readJsonBody(req);
        const history = Array.isArray(body.history) ? body.history.slice(-12) : [];
        const catalogMatches = Array.isArray(body.catalogMatches) ? body.catalogMatches : [];
        const cart = Array.isArray(body.cart) ? body.cart : [];
        const lastUserText = history.at(-1)?.parts?.[0]?.text || '';

        let reply = '';
        let mode = 'local';
        if (process.env.GEMINI_API_KEY) {
          try {
            reply = await callGemini(history, catalogMatches, cart);
            mode = 'gemini';
          } catch {
            reply = localAssistantReply(lastUserText, catalogMatches, cart);
          }
        } else if (process.env.OPENAI_API_KEY || process.env.OPENAI_BASE_URL) {
          try {
            reply = await callOpenAICompatible(history, catalogMatches, cart);
            mode = 'openai-compatible';
          } catch {
            reply = localAssistantReply(lastUserText, catalogMatches, cart);
          }
        } else {
          reply = localAssistantReply(lastUserText, catalogMatches, cart);
        }

        sendJson(res, 200, { reply, mode });
      } catch (err) {
        sendJson(res, err.status || 500, { error: err.message || 'Server error' });
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });
  server.on('close', () => db.close());
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createAppServer().listen(port, '127.0.0.1', () => {
    console.log(`SRM TRADERS running at http://localhost:${port}`);
  });
}
