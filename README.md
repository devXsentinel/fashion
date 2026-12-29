<p align="center">
  <img src="public/cdn/shop/files/fashion-logo.png" alt="fashion logo" width="220" />
</p>

<h1 align="center">fashion — Minimalist Outerwear &amp; Everyday Essentials Storefront</h1>

<p align="center">
  A full-featured, high-fashion e-commerce web application built with clean Nordic editorial aesthetics, bilingual English &amp; Arabic (RTL) support, interactive lookbooks, shoppable video reels, predictive search, wishlist persistence, and a zero-dependency Node.js storefront server.
</p>

<p align="center">
  <a href="https://fashion-teal-chi.vercel.app/" target="_blank">
    <img src="https://img.shields.io/badge/Live%20Demo-fashion--teal--chi.vercel.app-0f1011?style=flat-square&logo=vercel&logoColor=white" alt="Live Demo" />
  </a>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D18.0.0-0f1011?style=flat-square" alt="Node.js >= 18" />
  <img src="https://img.shields.io/badge/Dependencies-Zero-0f1011?style=flat-square" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/Locales-EN%20%7C%20AR%20(RTL)-0f1011?style=flat-square" alt="EN and AR RTL" />
  <img src="https://img.shields.io/badge/Catalog-17%20Products%20%C2%B7%206%20Collections-0f1011?style=flat-square" alt="17 Products 6 Collections" />
</p>

<p align="center">
  <strong>Live Site:</strong> <a href="https://fashion-teal-chi.vercel.app/">https://fashion-teal-chi.vercel.app/</a>
</p>

---

## Visual Showcase

### Storefront Hero &amp; Floating Glassmorphic Dock
![fashion storefront hero and glassmorphic dock](docs/images/hero-desktop.png)

### Product Carousel &amp; Color Swatches
![Product carousel with color swatches and quick-save](docs/images/products-carousel.png)

### Interactive Fall &rsquo;26 Lookbook (&ldquo;In This Look&rdquo;)
![Interactive Fall 26 Women lookbook with pinned pieces](docs/images/shoppable-lookbook.png)

### Collection Catalog &amp; Filtering
![Collection catalog grid with category navigation and sorting](docs/images/collection-page.png)

### Product Detail Page (PDP)
![Product detail gallery, variant selector, and delivery details](docs/images/product-detail.png)

### Editorial Footer
![fashion footer with brand mark, newsletter, and studio contact details](docs/images/footer.png)

### Mobile Experience (`390×844`)
<p align="center">
  <img src="docs/images/mobile-home.png" alt="fashion mobile responsive view" width="320" />
</p>

---

## Features

- **Custom Brand Identity (`fashion`)**: Bespoke monochrome geometric `F` prism mark and lowercase grotesque wordmark rendered across the floating pill dock, header, navigation drawer, favicon, and footer.
- **Floating Glassmorphic Dock Navigation**: Persistent translucent navigation pill with slide-out Menu drawer, live Predictive Search modal, Account view, Saved Wishlist drawer, and Cart drawer.
- **Interactive Merchandising**:
  - **Featured Hero Slideshow** with slide pagination and direct collection CTAs.
  - **Multi-Angle Product Cards** with hover/dot image scrubbing, color swatches, quick-save bookmarks, and Quick View (`Select options`).
  - **Shoppable Video Reels (&ldquo;Seen on you&rdquo;)** with local HD `.mp4` streaming (HTTP `206` byte-range support), mute/fullscreen toggles, and video-linked product drawers.
  - **Interactive Lookbook (&ldquo;Fall &rsquo;26 Women&rdquo;)** featuring 6 styled looks with numbered hotspots, piece-by-piece breakdowns, and full-look actions.
- **Live Storefront API (`server.js`)**:
  - **Predictive Search** (`/search/suggest` &amp; `/search?q=...`) filtering the product catalog in real time.
  - **Collection Sorting &amp; Section Rendering** (`?sort_by=price-ascending`, `price-descending`, `title-ascending`, `title-descending`, and `?section_id=...`).
  - **Session-Backed Cart API** (`/cart.js`, `/cart/add.js`, `/cart/change.js`, `/cart/update.js`, `/cart/clear.js`) with dynamic drawer HTML rendering and free-shipping progress bar.
  - **Saved / Wishlist System** backed by `localStorage` and hydrated product variant payloads.
- **Bilingual Support (English &amp; Arabic RTL)**: Full mirror of every storefront page under `/ar/...` with right-to-left layout and localized UI.

---

## Project Structure

```text
fashion/
├── server.js                 # Zero-dependency Node.js HTTP & Storefront API server
├── package.json              # Project manifest & npm start script
├── README.md                 # Project documentation & visual showcase
├── docs/
│   └── images/               # Desktop & mobile storefront screenshots
├── data/
│   ├── pages/                # 70+ rendered English & Arabic RTL HTML pages
│   │   ├── index.html
│   │   ├── collections/      # all, men, women, tops, bottom, featured, accessories
│   │   ├── products/         # 17 product detail pages
│   │   ├── pages/            # fashion (About), contact, privacy, refund, support, terms
│   │   ├── blogs/            # news
│   │   ├── search.html
│   │   ├── cart.html
│   │   └── ar/               # Arabic RTL storefront routes
│   └── store/                # Catalog JSON, collection mappings, saved views & section fragments
└── public/
    ├── cdn/                  # Local stylesheets, ES modules, product photography & HD videos
    └── vendor/               # GSAP & Three.js local bundles
```

---

## Getting Started

### Prerequisites
- **Node.js** `>= 18.0.0` (no external `npm` dependencies required)

### Run Locally

```bash
git clone https://github.com/devXsentinel/fashion.git
cd fashion
npm start
```

Then open **`http://127.0.0.1:3000/`** in your browser.

> You can customize the host or port using environment variables:
> `PORT=8080 HOST=0.0.0.0 node server.js`

---

## Key Routes

| Route | Description |
| :--- | :--- |
| `/` &amp; `/ar` | Main storefront homepage (EN &amp; AR RTL) |
| `/collections/all` | Complete 17-item outerwear &amp; essentials catalog |
| `/collections/women`, `/collections/men` | Curated gender collections |
| `/collections/tops`, `/collections/bottom`, `/collections/featured` | Category &amp; featured collections |
| `/products/<handle>` | Product detail view with gallery, sizing &amp; variant picker |
| `/pages/fashion` | Brand story &amp; craftsmanship overview |
| `/pages/contact` | Contact form, studio hours &amp; FAQ |
| `/search` | Full-catalog search results |
| `/cart` &amp; `/account` | Shopping bag &amp; account sign-in views |

---

## Studio Contact

- **Brand**: `fashion`
- **Email**: `hello@fashionstore.example`
- **Phone**: `+1 (555) 234-8910`
- **Studio**: `420 Mercer Street, Suite 3B, New York, NY 10013`
