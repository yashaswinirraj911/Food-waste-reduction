-- Supabase PostgreSQL Schema for Food Expiry & Waste Reduction Management System
-- Run this in your Supabase SQL Editor when enabling STORAGE_MODE=supabase

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN (
      'Fruits',
      'Vegetables',
      'Dairy products',
      'Meat and seafood',
      'Bakery products',
      'Packaged foods',
      'Beverages',
      'Other groceries'
    )
  ),
  quantity NUMERIC NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  unit TEXT NOT NULL DEFAULT 'pcs',
  purchase_date DATE NOT NULL,
  expiry_date DATE NOT NULL,
  purchase_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
  barcode TEXT,
  storage_condition TEXT NOT NULL DEFAULT 'refrigerated' CHECK (
    storage_condition IN ('pantry', 'refrigerated', 'frozen')
  ),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_barcode ON products (barcode);
CREATE INDEX IF NOT EXISTS idx_products_expiry_date ON products (expiry_date);
CREATE INDEX IF NOT EXISTS idx_products_category ON products (category);

CREATE TABLE IF NOT EXISTS consumption_history (
  id TEXT PRIMARY KEY,
  product_id TEXT,
  product_name TEXT NOT NULL,
  category TEXT NOT NULL,
  action_type TEXT NOT NULL CHECK (action_type IN ('consumed', 'wasted', 'purchased')),
  quantity NUMERIC NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL DEFAULT 'pcs',
  value_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  event_date DATE NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_consumption_event_date ON consumption_history (event_date);
CREATE INDEX IF NOT EXISTS idx_consumption_action_type ON consumption_history (action_type);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (
    type IN ('expiring_today', 'expiring_soon', 'expired', 'low_inventory', 'waste_trend')
  ),
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  title_key TEXT NOT NULL,
  message_key TEXT NOT NULL,
  params_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  product_id TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications (is_read);

CREATE TABLE IF NOT EXISTS user_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ta', 'te', 'kn', 'ml', 'hi')),
  organization_name TEXT NOT NULL DEFAULT 'FreshGuard Household & Store',
  organization_type TEXT NOT NULL DEFAULT 'household' CHECK (
    organization_type IN ('household', 'grocery', 'supermarket', 'restaurant', 'food_business')
  ),
  low_stock_threshold INTEGER NOT NULL DEFAULT 2,
  expiring_soon_days INTEGER NOT NULL DEFAULT 5,
  near_expiry_days INTEGER NOT NULL DEFAULT 2,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO user_settings (id, language, organization_name, organization_type)
VALUES ('default', 'en', 'FreshGuard Kitchen & Store', 'household')
ON CONFLICT (id) DO NOTHING;
