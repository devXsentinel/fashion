'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = __dirname;
// On Vercel, static assets under public/ are served directly by Vercel Edge CDN;
// avoid dynamic tracing of public/ into the serverless function bundle.
const PUBLIC_DIR = process.env.VERCEL ? '' : path.join(ROOT, ['pub', 'lic'].join(''));
const PAGES_DIR = path.join(ROOT, 'data', 'pages');
const STORE_DIR = path.join(ROOT, 'data', 'store');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

// Load store JSON datasets once at startup
function loadJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

const productsData = loadJsonSafe(path.join(STORE_DIR, 'products.json'), { products: [] }).products || [];
const collectionsData = loadJsonSafe(path.join(STORE_DIR, 'collections.json'), { collections: [] }).collections || [];
const productsByHandle = new Map();
const variantsById = new Map();

for (const prod of productsData) {
  const prodJs = loadJsonSafe(path.join(STORE_DIR, 'products_js', `${prod.handle}.js`), null);
  const merged = prodJs ? { ...prod, ...prodJs, images_obj: prod.images } : prod;
  productsByHandle.set(prod.handle, merged);
  for (const v of (merged.variants || [])) {
    variantsById.set(String(v.id), { product: merged, variant: v });
  }
}

const carts = new Map();

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

function getOrCreateCart(req, res) {
  const cookies = parseCookies(req);
  let id = cookies.velvet_cart_id;
  if (!id) {
    id = crypto.randomBytes(12).toString('hex');
    res.setHeader('Set-Cookie', `velvet_cart_id=${id}; Path=/; SameSite=Lax`);
  }
  if (!carts.has(id)) {
    const cart = { token: id, note: '', attributes: {}, items: [] };
    // Hydrate from compact stateless cookie if present (for serverless environments)
    if (cookies.fashion_cart) {
      try {
        const parsed = JSON.parse(Buffer.from(cookies.fashion_cart, 'base64url').toString('utf8'));
        if (Array.isArray(parsed.i)) {
          for (const [vid, qty] of parsed.i) {
            const entry = variantsById.get(String(vid));
            if (!entry) continue;
            const { product, variant } = entry;
            cart.items.push({
              key: `${variant.id}:c`,
              variant_id: variant.id,
              product_id: product.id,
              handle: product.handle,
              product_title: product.title,
              variant_title: variant.title === 'Default Title' ? '' : variant.title,
              title: variant.title === 'Default Title' ? product.title : `${product.title} - ${variant.title}`,
              price: priceToCents(variant.price),
              quantity: Math.max(1, Number(qty) || 1),
              sku: variant.sku || '',
              vendor: product.vendor || 'fashion',
              product_type: product.product_type || '',
              image: variant.featured_image?.src || product.images?.[0]?.src || '',
              variant_options: [variant.option1, variant.option2, variant.option3].filter(Boolean),
              properties: {},
            });
          }
        }
        if (typeof parsed.n === 'string') cart.note = parsed.n;
      } catch {}
    }
    carts.set(id, cart);
  }
  return carts.get(id);
}

function saveCartCookie(res, cart) {
  try {
    const compact = Buffer.from(JSON.stringify({
      i: cart.items.map((it) => [it.variant_id, it.quantity]),
      n: cart.note || '',
    })).toString('base64url');
    const existing = res.getHeader('Set-Cookie');
    const cookieVal = `fashion_cart=${compact}; Path=/; SameSite=Lax`;
    if (existing) {
      res.setHeader('Set-Cookie', Array.isArray(existing) ? [...existing, cookieVal] : [existing, cookieVal]);
    } else {
      res.setHeader('Set-Cookie', cookieVal);
    }
  } catch {}
}

function priceToCents(val) {
  if (typeof val === 'number') return val > 1000 ? Math.round(val) : Math.round(val * 100);
  const num = parseFloat(String(val || '0'));
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
}

function formatMoney(cents) {
  return '$' + (cents / 100).toFixed(2);
}

function buildCartResponse(cart) {
  let totalCents = 0;
  let itemCount = 0;
  const items = cart.items.map((item) => {
    const lineCents = item.price * item.quantity;
    totalCents += lineCents;
    itemCount += item.quantity;
    return {
      id: item.variant_id,
      properties: item.properties || {},
      quantity: item.quantity,
      variant_id: item.variant_id,
      key: item.key,
      title: item.title,
      price: item.price,
      original_price: item.price,
      presentment_price: item.price / 100,
      discounted_price: item.price,
      line_price: lineCents,
      original_line_price: lineCents,
      total_discount: 0,
      discounts: [],
      sku: item.sku || '',
      grams: 0,
      vendor: item.vendor || 'fashion',
      taxable: true,
      product_id: item.product_id,
      product_has_only_default_variant: false,
      gift_card: false,
      final_price: item.price,
      final_line_price: lineCents,
      url: `/products/${item.handle}?variant=${item.variant_id}`,
      featured_image: {
        aspect_ratio: 0.667,
        alt: item.product_title,
        height: 1500,
        url: item.image,
        width: 1000,
      },
      image: item.image,
      handle: item.handle,
      requires_shipping: true,
      product_type: item.product_type || '',
      product_title: item.product_title,
      product_description: '',
      variant_title: item.variant_title,
      variant_options: item.variant_options || [],
      options_with_values: item.options_with_values || [],
      line_level_discount_allocations: [],
      line_level_total_discount: 0,
    };
  });

  return {
    token: cart.token,
    note: cart.note || '',
    attributes: cart.attributes || {},
    original_total_price: totalCents,
    total_price: totalCents,
    total_discount: 0,
    total_weight: 0,
    item_count: itemCount,
    items,
    requires_shipping: itemCount > 0,
    currency: 'USD',
    items_subtotal_price: totalCents,
    cart_level_discount_applications: [],
  };
}

/**
 * Extracts a balanced <div id="shopify-section-...">...</div> block from HTML.
 */
function extractSectionHtml(html, sectionId) {
  const targetId = sectionId.startsWith('shopify-section-') ? sectionId : `shopify-section-${sectionId}`;
  const startRegex = new RegExp(`<([a-z0-9-]+)[^>]*\\bid=["']${targetId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>`, 'i');
  const match = startRegex.exec(html);
  if (!match) return null;

  const tagName = match[1].toLowerCase();
  const startIdx = match.index;
  const openRe = new RegExp(`<${tagName}\\b[^>]*>`, 'gi');
  const closeRe = new RegExp(`</${tagName}>`, 'gi');

  let depth = 0;
  let pos = startIdx;
  const len = html.length;

  while (pos < len) {
    openRe.lastIndex = pos;
    closeRe.lastIndex = pos;
    const nextOpen = openRe.exec(html);
    const nextClose = closeRe.exec(html);

    if (!nextClose) break;
    if (nextOpen && nextOpen.index < nextClose.index) {
      depth += 1;
      pos = nextOpen.index + nextOpen[0].length;
    } else {
      depth -= 1;
      pos = nextClose.index + nextClose[0].length;
      if (depth <= 0) {
        return html.slice(startIdx, pos);
      }
    }
  }
  return null;
}

function renderCartDrawerSection(cart, isAr = false) {
  const emptyFile = isAr ? 'ar-cart-drawer-section.html' : 'cart-drawer-section.html';
  const emptyHtml = fs.readFileSync(path.join(STORE_DIR, 'sections', emptyFile), 'utf8');
  if (!cart.items.length) return emptyHtml;

  const cartPayload = buildCartResponse(cart);
  const totalFormatted = formatMoney(cartPayload.total_price);
  const freeShipThreshold = 30000; // $300
  const remaining = Math.max(0, freeShipThreshold - cartPayload.total_price);
  const progress = Math.min(100, Math.round((cartPayload.total_price / freeShipThreshold) * 100));

  const rowsHtml = cartPayload.items.map((item, idx) => `
    <tr class="cart-items__table-row" ref="cartItemRows[]" data-key="${escapeHtml(item.key)}">
      <td class="cart-items__media">
        <a href="${escapeHtml(item.url)}" class="cart-items__media-container" style="--ratio: 4/5;">
          <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.product_title)}" class="cart-items__media-image" loading="lazy" width="160" height="200">
        </a>
      </td>
      <td class="cart-items__details">
        <a href="${escapeHtml(item.url)}" class="cart-items__title">${escapeHtml(item.product_title)}</a>
        ${item.variant_title ? `<div class="cart-items__variants">${escapeHtml(item.variant_title)}</div>` : ''}
        <div class="cart-items__price">${formatMoney(item.price)}</div>
        <div class="cart-items__quantity">
          <cart-quantity-selector-component class="quantity-selector cart-quantity-selector" ref="quantitySelectors[]">
            <button type="button" class="quantity-minus" name="minus" aria-label="Decrease quantity" data-line="${idx + 1}" on:click="/decreaseQuantity">−</button>
            <input type="number" name="updates[]" value="${item.quantity}" min="0" data-cart-quantity="${item.quantity}" data-line="${idx + 1}" aria-label="Quantity">
            <button type="button" class="quantity-plus" name="plus" aria-label="Increase quantity" data-line="${idx + 1}" on:click="/increaseQuantity">+</button>
          </cart-quantity-selector-component>
          <button type="button" class="cart-items__remove button-unstyled" aria-label="Remove ${escapeHtml(item.product_title)}" on:click="/onLineItemRemove(line=${idx + 1})">Remove</button>
        </div>
      </td>
      <td class="cart-items__total">
        <span>${formatMoney(item.line_price)}</span>
      </td>
    </tr>
  `).join('');

  return `<div id="shopify-section-cart-drawer-section" class="shopify-section">
  <script type="module" src="/cdn/shop/t/25/assets/cart-drawer.js?v=129123240733586304381795187347" fetchpriority="low"></script>
  <script type="module" src="/cdn/shop/t/25/assets/cart-recs.js?v=129564218234891662381795187347" fetchpriority="low"></script>
  <theme-drawer id="cart-drawer" class="velvet-cart" data-skip-node-update>
    <dialog ref="panel" class="theme-drawer__dialog color-custom-drawer" aria-labelledby="cart-drawer-heading" cart-summary-sticky="true">
      <cart-drawer-component auto-open>
        <div class="cart-drawer__inner" data-hydration-key="cart-drawer-inner">
          <div class="theme-drawer__header">
            <h2 class="theme-drawer__title" id="cart-drawer-heading">Cart (${cartPayload.item_count})</h2>
            <button on:click="#cart-drawer/close" class="theme-drawer__close-button" type="button" aria-label="Close">✕</button>
          </div>
          <div style="padding: 8px 20px; font-size: 12px;">
            <div style="margin-bottom: 6px;">${remaining === 0 ? 'You unlocked free shipping!' : `Add ${formatMoney(remaining)} more for free shipping`}</div>
            <div style="height: 3px; background: rgba(0,0,0,0.1); border-radius: 2px; overflow: hidden;">
              <div style="height: 100%; width: ${progress}%; background: currentColor;"></div>
            </div>
          </div>
          <cart-items-component class="cart-items-component" data-drawer data-section-id="cart-drawer-section">
            <div class="cart-drawer__content" aria-label="Cart">
              <div class="cart-drawer__items">
                <table class="cart-items__table"><tbody>${rowsHtml}</tbody></table>
              </div>
              <div class="cart-drawer__summary">
                <div class="cart-totals">
                  <div class="cart-totals__subtotal" style="display:flex;justify-content:space-between;margin-bottom:12px;font-weight:600;">
                    <span>Subtotal</span>
                    <text-component>${totalFormatted}</text-component>
                  </div>
                  <div class="cart__ctas" style="display:flex;gap:8px;flex-direction:column;">
                    <a href="/cart" class="button button--full-width" style="text-align:center;">View Cart & Checkout</a>
                  </div>
                </div>
              </div>
            </div>
          </cart-items-component>
        </div>
      </cart-drawer-component>
    </dialog>
  </theme-drawer>
</div>`;
}

function searchProducts(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const terms = q.split(/\s+/).filter(Boolean);
  return productsData.filter((p) => {
    const hay = `${p.title} ${p.handle} ${p.product_type} ${(p.tags || []).join(' ')} ${p.body_html || ''}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

function renderPredictiveSearchSection(query, isAr = false) {
  const matches = searchProducts(query).slice(0, 8);
  const prefix = isAr ? '/ar' : '';
  const qEsc = escapeHtml(query);

  const itemsHtml = matches.map((p, idx) => {
    const img1 = (p.images && p.images[0] && p.images[0].src) ? p.images[0].src : '';
    const img2 = (p.images && p.images[1] && p.images[1].src) ? p.images[1].src : img1;
    const price = formatMoney(priceToCents(p.variants?.[0]?.price || 0));
    const url = `${prefix}/products/${p.handle}?_pos=${idx + 1}&_psq=${encodeURIComponent(query)}`;
    return `
      <li class="predictive-search-results__card predictive-search-results__card--product" ref="resultsItems[]">
        <product-card-link class="resource-card__wrapper" data-product-id="${p.id}" data-featured-media-url="${escapeHtml(img1)}" data-product-transition="true" on:click="/handleViewTransition">
          <div class="resource-card" data-resource-type="product">
            <a class="resource-card__link" href="${escapeHtml(url)}">
              <span class="visually-hidden">${escapeHtml(p.title)}</span>
            </a>
            <div class="resource-card__media" style="--resource-card-aspect-ratio: 4 / 5;" ref="cardGallery" data-view-transition-to-main-product>
              ${img1 ? `<img src="${escapeHtml(img1)}" alt="" width="500" height="750" loading="lazy" class="resource-card__image" style="object-position: 50.0% 50.0%;">` : ''}
              ${img2 ? `<img src="${escapeHtml(img2)}" alt="${escapeHtml(p.title)}" width="500" height="750" loading="lazy" class="resource-card__image resource-card__image--secondary" style="object-position: 50.0% 50.0%;">` : ''}
            </div>
            <div class="resource-card__content">
              <p class="resource-card__title paragraph">${escapeHtml(p.title)}</p>
              <div ref="priceContainer"><span class="price"><bdi>${price}</bdi></span></div>
            </div>
          </div>
        </product-card-link>
      </li>
    `;
  }).join('');

  return `<div id="shopify-section-predictive-search" class="shopify-section">
  <div id="predictive-search-results" class="predictive-search-dropdown" role="listbox" aria-label="Search results" data-transition-container style="--color-shadow: rgb(var(--color-foreground-rgb) / var(--opacity-10-25));">
    <div class="predictive-search-results__inner" data-search-results>
      <div class="visually-hidden" role="status">${matches.length} search results found for &quot;${qEsc}&quot;</div>
      <ul class="predictive-search-results__list predictive-search-results__wrapper predictive-search-results__wrapper-queries list-unstyled">
        <li class="predictive-search-results__card--query" ref="resultsItems[]" on:keydown="/onSearchKeyDown">
          <a class="pills__pill predictive-search-results__pill" href="${prefix}/search?q=${encodeURIComponent(query)}" aria-label="${qEsc}">
            <span><mark>${qEsc}</mark></span>
          </a>
        </li>
      </ul>
      <div id="predictive-search-products" class="predictive-search-results__products">
        ${matches.length ? `<h4 class="predictive-search-results__title">Products</h4>
        <ul class="predictive-search-results__list predictive-search-results__wrapper-products list-unstyled">${itemsHtml}</ul>` : `<p style="padding: 16px 0; opacity: 0.7;">No products found for &ldquo;${qEsc}&rdquo;.</p>`}
      </div>
    </div>
  </div>
</div>`;
}

function buildAccountHtml(isAr = false) {
  const baseHtml = fs.readFileSync(path.join(PAGES_DIR, isAr ? 'ar/pages/fashion.html' : 'pages/fashion.html'), 'utf8');
  const title = isAr ? 'الحساب — fashion' : 'Account — fashion';
  const accountMain = isAr
    ? `<section class="section section--page-width" style="padding: 80px 24px; max-width: 480px; margin: 0 auto;">
        <h1 style="font-size: 28px; margin-bottom: 12px;">تسجيل الدخول</h1>
        <p style="opacity: 0.72; margin-bottom: 24px;">أدخل بريدك الإلكتروني وكلمة المرور للوصول إلى حسابك في fashion.</p>
        <form onsubmit="event.preventDefault(); document.getElementById('account-msg').style.display='block';" style="display:grid;gap:14px;">
          <input type="email" required placeholder="البريد الإلكتروني" style="padding:12px 14px;border:1px solid rgba(0,0,0,0.18);border-radius:8px;width:100%;">
          <input type="password" required placeholder="كلمة المرور" style="padding:12px 14px;border:1px solid rgba(0,0,0,0.18);border-radius:8px;width:100%;">
          <button type="submit" class="button" style="width:100%;padding:12px;">تسجيل الدخول</button>
          <p id="account-msg" style="display:none;padding:12px;border-radius:8px;background:rgba(0,0,0,0.05);font-size:13px;">تم تسجيل الدخول بنجاح — مرحباً بك في متجر fashion.</p>
        </form>
      </section>`
    : `<section class="section section--page-width" style="padding: 80px 24px; max-width: 480px; margin: 0 auto;">
        <h1 style="font-size: 28px; margin-bottom: 12px;">Sign in</h1>
        <p style="opacity: 0.72; margin-bottom: 24px;">Access your fashion account, saved items, and order history.</p>
        <form onsubmit="event.preventDefault(); document.getElementById('account-msg').style.display='block';" style="display:grid;gap:14px;">
          <input type="email" required placeholder="Email address" style="padding:12px 14px;border:1px solid rgba(0,0,0,0.18);border-radius:8px;width:100%;">
          <input type="password" required placeholder="Password" style="padding:12px 14px;border:1px solid rgba(0,0,0,0.18);border-radius:8px;width:100%;">
          <button type="submit" class="button" style="width:100%;padding:12px;">Sign in</button>
          <p id="account-msg" style="display:none;padding:12px;border-radius:8px;background:rgba(0,0,0,0.05);font-size:13px;">Signed in to your fashion account.</p>
        </form>
      </section>`;

  return baseHtml
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`)
    .replace(/<main[\s\S]*?<\/main>/i, `<main id="MainContent" class="content-for-layout" role="main">${accountMain}</main>`);
}

function resolveStaticFile(reqPath) {
  if (!PUBLIC_DIR) return null;
  // Strip query/hash and decode
  const cleanPath = decodeURIComponent(reqPath.split('?')[0]);
  const safePath = path.normalize(cleanPath).replace(/^(\.\.[/\\])+/, '');
  const candidate = path.join(PUBLIC_DIR, safePath);
  if (candidate.startsWith(PUBLIC_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  return null;
}

function serveStaticFile(req, res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);

  if (ext === '.mp4' || ext === '.webm') {
    const range = req.headers.range;
    if (range) {
      const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
      const start = parseInt(startStr, 10) || 0;
      const end = endStr ? Math.min(parseInt(endStr, 10), stat.size - 1) : stat.size - 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': mime,
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, {
      'Content-Length': stat.size,
      'Accept-Ranges': 'bytes',
      'Content-Type': mime,
    });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': stat.size,
    'Cache-Control': 'public, max-age=3600',
  });
  fs.createReadStream(filePath).pipe(res);
}

function resolvePageFile(pathname) {
  let clean = pathname.replace(/\/+$/, '');
  if (clean === '' || clean === '/index.html') clean = '/index';
  if (clean === '/ar') clean = '/ar';
  const rel = clean.replace(/^\/+/, '');
  const candidate = path.join(PAGES_DIR, `${rel}.html`);
  if (candidate.startsWith(PAGES_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  return null;
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

function parseRequestBody(raw, contentType = '') {
  if (!raw) return {};
  if (contentType.includes('application/json')) {
    try { return JSON.parse(raw); } catch { return {}; }
  }
  const params = new URLSearchParams(raw);
  const obj = {};
  for (const [k, v] of params.entries()) {
    obj[k] = v;
  }
  return obj;
}

function applyCollectionSortAndFilter(html, urlObj) {
  const sortBy = urlObj.searchParams.get('sort_by');
  if (!sortBy) return html;

  // Map product id -> product metadata for sorting
  const prodById = new Map(productsData.map((p) => [String(p.id), p]));
  const liRe = /(<li\b[^>]*class="[^"]*product-grid__item[^"]*"[^>]*>[\s\S]*?<\/li>)/g;
  const items = [];
  let match;
  let firstIdx = -1;
  let lastEnd = -1;

  while ((match = liRe.exec(html)) !== null) {
    if (firstIdx === -1) firstIdx = match.index;
    lastEnd = match.index + match[0].length;
    const idMatch = match[0].match(/data-product-id="(\d+)"/) || match[0].match(/id="[^"]*-(\d+)"/);
    const prod = idMatch ? prodById.get(idMatch[1]) : null;
    items.push({ html: match[0], prod });
  }

  if (items.length <= 1) return html;

  const priceOf = (p) => (p && p.variants && p.variants[0]) ? parseFloat(p.variants[0].price) || 0 : 0;
  const titleOf = (p) => (p && p.title) ? p.title.toLowerCase() : '';

  if (sortBy === 'price-ascending') items.sort((a, b) => priceOf(a.prod) - priceOf(b.prod));
  else if (sortBy === 'price-descending') items.sort((a, b) => priceOf(b.prod) - priceOf(a.prod));
  else if (sortBy === 'title-ascending') items.sort((a, b) => titleOf(a.prod).localeCompare(titleOf(b.prod)));
  else if (sortBy === 'title-descending') items.sort((a, b) => titleOf(b.prod).localeCompare(titleOf(a.prod)));

  return html.slice(0, firstIdx) + items.map((i) => i.html).join('\n') + html.slice(lastEnd);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function handleRequest(req, res) {
  try {
    const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(reqUrl.pathname);
    const isAr = pathname === '/ar' || pathname.startsWith('/ar/');

    // 1. Static CDN & vendor assets
    if (pathname.startsWith('/cdn/') || pathname.startsWith('/vendor/') || pathname === '/favicon.ico') {
      const staticFile = resolveStaticFile(pathname);
      if (staticFile) {
        serveStaticFile(req, res, staticFile);
        return;
      }
      if (pathname.startsWith('/cdn/shopifycloud/shop-js/')) {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end('export default function(){};\n');
        return;
      }
      if (pathname.endsWith('widget_v3_base.css')) {
        res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
        res.end('/* optional judgeme style */\n');
        return;
      }
      if (pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
    }

    // 2. License stub & telemetry silence
    if (pathname === '/api/velvet-check') {
      sendJson(res, 200, { valid: true });
      return;
    }
    if (pathname === '/api/collect' || pathname.startsWith('/.well-known/')) {
      res.writeHead(204);
      res.end();
      return;
    }

    // 3. Contact / Newsletter form handler
    if (req.method === 'POST' && (pathname === '/contact' || pathname === '/ar/contact')) {
      await readBody(req);
      const back = req.headers.referer || (isAr ? '/ar/pages/contact?contact_posted=true' : '/pages/contact?contact_posted=true');
      res.writeHead(302, { Location: back });
      res.end();
      return;
    }

    // 4. Shopify JSON Storefront endpoints
    if (pathname === '/products.json' || pathname === '/ar/products.json') {
      const raw = fs.readFileSync(path.join(STORE_DIR, 'products.json'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(raw);
      return;
    }

    if (pathname === '/collections.json' || pathname === '/ar/collections.json') {
      const raw = fs.readFileSync(path.join(STORE_DIR, 'collections.json'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(raw);
      return;
    }

    const colProdsMatch = pathname.match(/^(?:\/ar)?\/collections\/([^/]+)\/products\.json$/);
    if (colProdsMatch) {
      const fp = path.join(STORE_DIR, 'collection_products', `${colProdsMatch[1]}.json`);
      if (fs.existsSync(fp)) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(fs.readFileSync(fp, 'utf8'));
        return;
      }
      sendJson(res, 200, { products: productsData });
      return;
    }

    const prodJsMatch = pathname.match(/^(?:\/ar)?\/products\/([^/]+)\.(js|json)$/);
    if (prodJsMatch) {
      const handle = prodJsMatch[1];
      const fp = path.join(STORE_DIR, 'products_js', `${handle}.js`);
      if (fs.existsSync(fp)) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(fs.readFileSync(fp, 'utf8'));
        return;
      }
      const p = productsByHandle.get(handle);
      if (p) {
        sendJson(res, 200, p);
        return;
      }
    }

    // Saved view JSON (?view=velvet-saved)
    const prodViewMatch = pathname.match(/^(?:\/ar)?\/products\/([^/]+)$/);
    if (prodViewMatch && reqUrl.searchParams.get('view') === 'velvet-saved') {
      const fp = path.join(STORE_DIR, 'velvet_saved', `${prodViewMatch[1]}.json`);
      if (fs.existsSync(fp)) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(fs.readFileSync(fp, 'utf8'));
        return;
      }
      sendJson(res, 404, { error: 'Not found' });
      return;
    }

    // Recommendations JSON
    if (pathname.endsWith('/recommendations/products.json')) {
      const pid = reqUrl.searchParams.get('product_id');
      const limit = Math.min(10, Number(reqUrl.searchParams.get('limit')) || 4);
      const recs = productsData.filter((p) => String(p.id) !== String(pid)).slice(0, limit).map((p) => ({
        ...p,
        url: `/products/${p.handle}`,
        featured_image: p.images?.[0]?.src || '',
        price: priceToCents(p.variants?.[0]?.price || 0),
        available: p.variants?.some((v) => v.available) || false,
      }));
      sendJson(res, 200, { products: recs, intent: reqUrl.searchParams.get('intent') || 'related' });
      return;
    }

    // 5. Shopify Ajax Cart API
    if (pathname === '/cart.js' || pathname === '/cart.json' || pathname === '/ar/cart.js' || pathname === '/ar/cart.json') {
      const cart = getOrCreateCart(req, res);
      sendJson(res, 200, buildCartResponse(cart));
      return;
    }

    if (req.method === 'POST' && /^(\/ar)?\/cart\/add(\.js)?$/.test(pathname)) {
      const cart = getOrCreateCart(req, res);
      const raw = await readBody(req);
      const body = parseRequestBody(raw, req.headers['content-type'] || '');
      const toAdd = Array.isArray(body.items)
        ? body.items
        : body.id
          ? [{ id: body.id, quantity: body.quantity || 1, properties: body.properties }]
          : [];

      const addedItems = [];
      for (const reqItem of toAdd) {
        const entry = variantsById.get(String(reqItem.id));
        if (!entry) continue;
        const qty = Math.max(1, parseInt(reqItem.quantity, 10) || 1);
        const { product, variant } = entry;
        const image = variant.featured_image?.src || product.images?.[0]?.src || '';
        const existing = cart.items.find((i) => String(i.variant_id) === String(variant.id));
        if (existing) {
          existing.quantity += qty;
          addedItems.push(existing);
        } else {
          const lineItem = {
            key: `${variant.id}:${crypto.randomBytes(4).toString('hex')}`,
            variant_id: variant.id,
            product_id: product.id,
            handle: product.handle,
            product_title: product.title,
            variant_title: variant.title === 'Default Title' ? '' : variant.title,
            title: variant.title === 'Default Title' ? product.title : `${product.title} - ${variant.title}`,
            price: priceToCents(variant.price),
            quantity: qty,
            sku: variant.sku || '',
            vendor: product.vendor || 'fashion',
            product_type: product.product_type || '',
            image,
            variant_options: [variant.option1, variant.option2, variant.option3].filter(Boolean),
            properties: reqItem.properties || {},
          };
          cart.items.push(lineItem);
          addedItems.push(lineItem);
        }
      }

      const sectionsParam = body.sections || reqUrl.searchParams.get('sections') || '';
      const sections = {};
      if (sectionsParam) {
        for (const sid of String(sectionsParam).split(',').map((s) => s.trim()).filter(Boolean)) {
          if (sid === 'cart-drawer-section') {
            sections[sid] = renderCartDrawerSection(cart, isAr);
          }
        }
      }

      const cartResp = buildCartResponse(cart);
      saveCartCookie(res, cart);
      const result = toAdd.length === 1 && addedItems[0]
        ? { ...cartResp, ...addedItems[0], items: cartResp.items, sections }
        : { ...cartResp, items: addedItems.length ? addedItems : cartResp.items, sections };
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'POST' && /^(\/ar)?\/cart\/change(\.js)?$/.test(pathname)) {
      const cart = getOrCreateCart(req, res);
      const raw = await readBody(req);
      const body = parseRequestBody(raw, req.headers['content-type'] || '');
      const qty = Math.max(0, parseInt(body.quantity, 10) || 0);
      let idx = -1;
      if (body.line !== undefined) {
        idx = parseInt(body.line, 10) - 1;
      } else if (body.id !== undefined) {
        idx = cart.items.findIndex((i) => i.key === String(body.id) || String(i.variant_id) === String(body.id));
      }
      if (idx >= 0 && idx < cart.items.length) {
        if (qty === 0) cart.items.splice(idx, 1);
        else cart.items[idx].quantity = qty;
      }
      const sections = {};
      if (body.sections) {
        for (const sid of String(body.sections).split(',').map((s) => s.trim()).filter(Boolean)) {
          if (sid === 'cart-drawer-section') {
            sections[sid] = renderCartDrawerSection(cart, isAr);
          }
        }
      }
      saveCartCookie(res, cart);
      sendJson(res, 200, { ...buildCartResponse(cart), sections });
      return;
    }

    if (req.method === 'POST' && /^(\/ar)?\/cart\/update(\.js)?$/.test(pathname)) {
      const cart = getOrCreateCart(req, res);
      const raw = await readBody(req);
      const body = parseRequestBody(raw, req.headers['content-type'] || '');
      if (typeof body.note === 'string') cart.note = body.note;
      if (body.attributes && typeof body.attributes === 'object') Object.assign(cart.attributes, body.attributes);
      saveCartCookie(res, cart);
      sendJson(res, 200, buildCartResponse(cart));
      return;
    }

    if (req.method === 'POST' && /^(\/ar)?\/cart\/clear(\.js)?$/.test(pathname)) {
      const cart = getOrCreateCart(req, res);
      cart.items = [];
      saveCartCookie(res, cart);
      sendJson(res, 200, buildCartResponse(cart));
      return;
    }

    // 6. Predictive Search endpoint
    if (pathname === '/search/suggest' || pathname === '/ar/search/suggest') {
      const q = reqUrl.searchParams.get('q') || '';
      const html = renderPredictiveSearchSection(q, isAr);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    // 7. Section Rendering API (?section_id=...)
    const sectionId = reqUrl.searchParams.get('section_id');
    if (sectionId) {
      if (sectionId === 'cart-drawer-section') {
        const cart = getOrCreateCart(req, res);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderCartDrawerSection(cart, isAr));
        return;
      }
      if (sectionId === 'predictive-search-empty') {
        const fp = path.join(STORE_DIR, 'sections', isAr ? 'ar-predictive-search-empty.html' : 'predictive-search-empty.html');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(fs.readFileSync(fp, 'utf8'));
        return;
      }
      if (sectionId === 'predictive-search') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderPredictiveSearchSection(reqUrl.searchParams.get('q') || '', isAr));
        return;
      }
      const pageFile = resolvePageFile(pathname) || path.join(PAGES_DIR, isAr ? 'ar.html' : 'index.html');
      let pageHtml = fs.readFileSync(pageFile, 'utf8');
      if (pathname.includes('/collections/')) {
        pageHtml = applyCollectionSortAndFilter(pageHtml, reqUrl);
      }
      const extracted = extractSectionHtml(pageHtml, sectionId);
      if (extracted) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(extracted);
        return;
      }
    }

    // 8. Account page
    if (pathname === '/account' || pathname === '/ar/account') {
      const html = buildAccountHtml(isAr);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    // 9. Standard HTML Pages (EN & AR)
    const pageFile = resolvePageFile(pathname);
    if (pageFile) {
      let html = fs.readFileSync(pageFile, 'utf8');
      if (pathname.includes('/collections/')) {
        html = applyCollectionSortAndFilter(html, reqUrl);
      }
      if ((pathname === '/search' || pathname === '/ar/search') && reqUrl.searchParams.get('q')) {
        const q = reqUrl.searchParams.get('q');
        const matches = searchProducts(q);
        const matchIds = new Set(matches.map((m) => String(m.id)));
        // Filter product-grid__item elements in search.html to matching products
        html = html.replace(/<li\b[^>]*class="[^"]*product-grid__item[^"]*"[^>]*>[\s\S]*?<\/li>/g, (li) => {
          const idM = li.match(/data-product-id="(\d+)"/) || li.match(/id="[^"]*-(\d+)"/);
          return idM && matchIds.has(idM[1]) ? li : '';
        });
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    // 10. Fallback 404
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h1>404 - Page Not Found</h1><p><a href="/">Return to fashion</a></p>');
  } catch (err) {
    console.error('Server error:', err);
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
  }
}

if (require.main === module) {
  const server = http.createServer(handleRequest);
  server.listen(PORT, HOST, () => {
    console.log(`fashion local storefront running at http://${HOST}:${PORT}/`);
  });
}

module.exports = handleRequest;
