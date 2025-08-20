
# itchio-gems-server

A minimal Node.js/Express server that implements an itch.io Sub-products/DLC **Redeem URL** flow to credit **gems** for a web game.

## What you get
- **Redeem endpoint** (`/redeem`) to handle the redirect from itch.io after purchase (with `jwt`).
- **Anti double-claim** with atomic insert of `purchase_id`.
- **Purchase URL generator** (`/purchase-url`) that signs `metadata` JWT with your **Redeem Secret** so you can associate purchases to your in-game user ID.
- **Balance** endpoint (`/balance`) and **spend** endpoint (`/spend`) for your game client.
- **SQLite** persistence (`data/gems.db`).

## Prereqs
- Node.js 18+
- Create sub-products on itch.io for your game page:
  - 100 gems = 1 EUR
  - 600 gems = 5 EUR
  - 1500 gems = 10 EUR
- On the **Sub-products & DLC** page, set a **Redeem URL** to your server: `https://YOUR_SERVER/redeem`
  - Copy the **Redeem Secret** shown there.

## Configure
Copy `.env.sample` to `.env` and fill in:

```
PORT=8080
# Base purchase URL for your game (found on your game's /purchase page)
ITCH_PURCHASE_BASE_URL=https://YOURGAME.itch.io/YOURPAGE/purchase
# Redeem secret from the Sub-products page (used to verify JWT + sign metadata)
ITCH_REDEEM_SECRET=replace_with_secret
# Optional server-side API key and game ID if you want to cross-check purchases later
ITCH_API_KEY=
ITCH_GAME_ID=
# SQLite path
DB_PATH=./data/gems.db
# Map your products to gem amounts (using sub_product_id and/or external_id from itch)
SKU_GEMS_100_ID=
SKU_GEMS_600_ID=
SKU_GEMS_1500_ID=
SKU_GEMS_100_EXT=GEMS100
SKU_GEMS_600_EXT=GEMS600
SKU_GEMS_1500_EXT=GEMS1500
# Allowed CORS origin for your web game iframe (optional)
ALLOWED_ORIGIN=
```

Create the DB (optional—server auto-creates tables on first run):

```
npm i
npm run start
```

## Endpoints

### `GET /purchase-url?sku=GEMS100|GEMS600|GEMS1500&user_id=PLAYER123`
Returns `{ url }` for opening the itch.io payment overlay/page with a **signed** `metadata` JWT that contains `user_id`.
Your client should open this URL in the **top window** (breaks out of the iframe).

### `GET /redeem?jwt=...`
Called by itch.io after successful purchase. Verifies JWT with `ITCH_REDEEM_SECRET`, credits gems based on `sub_product_id` or `external_id`, records `purchase_id` atomically, and then renders a success page.

### `GET /balance?user_id=PLAYER123`
Returns `{ user_id, gems }`.

### `POST /spend`
Body: `{ user_id, amount, reason }` — deducts gems if sufficient. Returns new balance.

## Client Integration (vanilla JS)
```html
<script>
async function buy(sku){
  const user_id = window.localStorage.getItem('player_id') || crypto.randomUUID();
  window.localStorage.setItem('player_id', user_id);

  const res = await fetch('https://YOUR_SERVER/purchase-url?sku='+sku+'&user_id='+encodeURIComponent(user_id));
  const data = await res.json();

  // Open in top frame so itch.io purchase UI works
  window.top.location.href = data.url;
}

async function refreshBalance(){
  const user_id = window.localStorage.getItem('player_id');
  if(!user_id) return;
  const res = await fetch('https://YOUR_SERVER/balance?user_id='+encodeURIComponent(user_id));
  const data = await res.json();
  document.getElementById('gems').textContent = data.gems;
}
</script>

<button onclick="buy('GEMS100')">Buy 100 gems (€1)</button>
<button onclick="buy('GEMS600')">Buy 600 gems (€5)</button>
<button onclick="buy('GEMS1500')">Buy 1500 gems (€10)</button>
<div>Your gems: <span id="gems">0</span></div>
```
