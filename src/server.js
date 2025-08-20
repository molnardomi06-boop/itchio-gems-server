
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import cors from 'cors';
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';
import path from 'path';
import { fileURLToPath } from 'url';
import { db, initDb, creditGems, getBalance, spendGems, recordPurchase } from './db.js';

dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(helmet());
app.use(express.json());
app.use(morgan('dev'));

const allowedOrigin = process.env.ALLOWED_ORIGIN;
if (allowedOrigin) {
  app.use(cors({ origin: allowedOrigin, credentials: false }));
} else {
  app.use(cors());
}

await initDb();

const PORT = process.env.PORT || 8080;
const REDEEM_SECRET = process.env.ITCH_REDEEM_SECRET;
const PURCHASE_BASE = process.env.ITCH_PURCHASE_BASE_URL;

if (!REDEEM_SECRET || !PURCHASE_BASE) {
  console.warn('Missing ITCH_REDEEM_SECRET or ITCH_PURCHASE_BASE_URL in .env');
}

const skuConfig = {
  GEMS100: {
    subProductId: process.env.SKU_GEMS_100_ID || null,
    externalId: process.env.SKU_GEMS_100_EXT || 'GEMS100',
    gems: 100
  },
  GEMS600: {
    subProductId: process.env.SKU_GEMS_600_ID || null,
    externalId: process.env.SKU_GEMS_600_EXT || 'GEMS600',
    gems: 600
  },
  GEMS1500: {
    subProductId: process.env.SKU_GEMS_1500_ID || null,
    externalId: process.env.SKU_GEMS_1500_EXT || 'GEMS1500',
    gems: 1500
  }
};

// Health
app.get('/health', (_req, res) => res.json({ ok: true }));

// Generate purchase URL with signed metadata (user_id)
app.get('/purchase-url', (req, res) => {
  try {
    const { sku, user_id } = req.query;
    if (!sku || !user_id) return res.status(400).json({ error: 'Missing sku or user_id' });
    const skuEntry = skuConfig[sku];
    if (!skuEntry) return res.status(400).json({ error: 'Unknown sku' });

    const metadata = jwt.sign({ user_id }, REDEEM_SECRET);
    const params = new URLSearchParams();
    if (skuEntry.subProductId) {
      params.set('sub_product_id', String(skuEntry.subProductId));
    } else {
      params.set('external_product_id', skuEntry.externalId);
    }
    params.set('metadata', metadata);

    const url = `${PURCHASE_BASE}?${params.toString()}`;
    res.json({ url });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'internal' });
  }
});

// Redeem handler (itch.io redirects here with ?jwt=...)
app.get('/redeem', async (req, res) => {
  try {
    const token = req.query.jwt;
    if (!token) return res.status(400).sendFile(path.join(__dirname, '../public/error.html'));

    const payload = jwt.verify(token, REDEEM_SECRET);
    // payload: { purchase_id, sub_product_id, external_id, iat, exp, metadata? }
    const { purchase_id, sub_product_id, external_id, metadata } = payload;

    // Extract user_id from metadata if present
    let user_id = null;
    if (metadata) {
      try {
        const md = typeof metadata === 'string' ? jwt.verify(metadata, REDEEM_SECRET) : metadata;
        user_id = md.user_id || null;
      } catch {}
    }

    // Determine gem amount
    const match = Object.values(skuConfig).find(sku => 
      (sku.subProductId && String(sku.subProductId) === String(sub_product_id)) ||
      (sku.externalId && sku.externalId === external_id)
    );
    if (!match) {
      console.warn('Unknown sub product', { sub_product_id, external_id });
      return res.status(400).sendFile(path.join(__dirname, '../public/error.html'));
    }

    // Atomic record purchase; if already exists, no double credit
    const recorded = recordPurchase(purchase_id);
    if (!recorded) {
      // Already claimed; just show success page to avoid leaking info
      return res.sendFile(path.join(__dirname, '../public/success.html'));
    }

    // Credit account; if no user_id, create fallback receipt bucket
    const account = user_id || `UNASSIGNED:${purchase_id}`;
    creditGems(account, match.gems);

    res.sendFile(path.join(__dirname, '../public/success.html'));
  } catch (e) {
    console.error('Redeem error', e);
    res.status(400).sendFile(path.join(__dirname, '../public/error.html'));
  }
});

// Balance
app.get('/balance', (req, res) => {
  const { user_id } = req.query;
  if (!user_id) return res.status(400).json({ error: 'Missing user_id' });
  const gems = getBalance(user_id);
  res.json({ user_id, gems });
});

// Spend
app.post('/spend', (req, res) => {
  const { user_id, amount, reason } = req.body || {};
  if (!user_id || !Number.isFinite(Number(amount))) {
    return res.status(400).json({ error: 'Missing user_id or amount' });
  }
  try {
    const newBalance = spendGems(user_id, Number(amount), reason || 'spend');
    res.json({ user_id, gems: newBalance });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Static pages
app.use(express.static(path.join(__dirname, '../public')));

app.listen(PORT, () => {
  console.log(`Gems server listening on :${PORT}`);
});
