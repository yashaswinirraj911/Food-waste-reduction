# FreshGuard — Food Expiry & Waste Reduction Management System

An intelligent full-stack web application for households, grocery stores, supermarkets, restaurants, and food businesses to track food inventory, predict expiry risk, scan barcodes/QR codes, reduce waste, and analyze financial impact in Indian Rupees (`₹`).

## Key Features

- **Professional Dashboard**: Live KPIs (Total Products, Nearing Expiry, Expired, Fresh, Total Waste, Money Saved, Waste Reduction Rate) and 5 interactive Recharts visualizations (Monthly Waste vs Consumed, Money Saved Over Time, Expiry Horizon Trends, Category Distribution, Consumption Statistics).
- **Food Inventory Management**: Full CRUD with 8 categories, purchase/expiry dates, INR (`₹`) pricing (`Intl.NumberFormat('en-IN')`), storage conditions (`refrigerated`, `pantry`, `frozen`), automatic expiry status calculation (`Fresh`, `Expiring Soon`, `Near Expiry`, `Expired`), search/filter/sort, and partial/full Consume & Mark Waste logging.
- **Live QR Code & Barcode Scanner**: Real `getUserMedia` camera feed defaulting to rear camera on mobile, front/rear camera switching, Start/Stop controls, native `BarcodeDetector` API with `@zxing/browser` fallback for QR, EAN-13, EAN-8, UPC-A, UPC-E, CODE-128, and CODE-39, automatic inventory lookup, and quick-add for unknown codes.
- **Smart Food Expiry Prediction**: Explainable rule-based heuristic engine evaluating category perishability, shelf-life ratio, and storage suitability with Consume-First priority ranking and an ML-ready `FreshnessFeatureVector` schema.
- **Notification & Alert System**: Unread badges and full history for expiring today, expiring soon, expired, low inventory, and food waste trends.
- **Waste Reduction Recommendations**: Consume-first checklist, recipe suggestions matched to available/expiring inventory, leftover tips, and frequently wasted category analysis.
- **Multi-Language Support (i18n)**: Instant zero-reload switching between **English**, **Kannada (`ಕನ್ನಡ`)**, and **Hindi (`हिन्दी`)** persisted in database settings.
- **Reports & Analytics**: Date-range filtering, monthly/yearly INR breakdowns, category waste analysis, and RFC-4180 CSV export.
- **Dual Database Backend (SQLite + Supabase)**: Works out of the box with local `node:sqlite` (`server/data/food_waste.db`) and switches to Supabase Cloud PostgreSQL (`supabase/schema.sql`) when `STORAGE_MODE=supabase` is configured in `.env`. Never silently falls back to local storage if cloud sync fails.

## Setup & Running

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment (optional for Supabase)**:
   Copy `.env.example` to `.env`:
   - Default (`STORAGE_MODE=local`): runs immediately against local SQLite (`server/data/food_waste.db`).
   - Cloud (`STORAGE_MODE=supabase`): run `supabase/schema.sql` in your Supabase SQL Editor and set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `.env` (server-side only).

3. **Run in development**:
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - Backend API: `http://localhost:4000`

4. **Build for production**:
   ```bash
   npm run build
   npm run build:server
   npm start
   ```
