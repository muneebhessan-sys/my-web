CREATE TABLE owners (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE sessions (
  session_hash TEXT PRIMARY KEY CHECK (length(session_hash) = 64),
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  revoked_at INTEGER
) STRICT;
CREATE INDEX sessions_owner_expiry ON sessions(owner_id, expires_at);

CREATE TABLE auth_attempts (
  key_hash TEXT PRIMARY KEY CHECK (length(key_hash) = 64),
  window_started_at INTEGER NOT NULL,
  failure_count INTEGER NOT NULL CHECK (failure_count >= 0),
  blocked_until INTEGER
) STRICT;

CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  code TEXT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  primary_phone TEXT,
  secondary_phone TEXT,
  address TEXT,
  notes TEXT,
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, code)
) STRICT;

CREATE TABLE suppliers (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  code TEXT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  primary_phone TEXT,
  secondary_phone TEXT,
  address TEXT,
  notes TEXT,
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, code)
) STRICT;

CREATE TABLE products (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  code TEXT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  unit TEXT NOT NULL DEFAULT 'unit',
  selling_rate_paisa INTEGER NOT NULL DEFAULT 0 CHECK (selling_rate_paisa >= 0),
  purchase_rate_paisa INTEGER CHECK (purchase_rate_paisa IS NULL OR purchase_rate_paisa >= 0),
  low_stock_threshold_milli INTEGER CHECK (low_stock_threshold_milli IS NULL OR low_stock_threshold_milli >= 0),
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, code)
) STRICT;

CREATE TABLE sales_invoices (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  customer_id TEXT,
  document_number TEXT NOT NULL,
  invoice_date TEXT NOT NULL,
  due_date TEXT,
  status TEXT NOT NULL CHECK (status IN ('draft', 'posted', 'void', 'reversed')),
  subtotal_paisa INTEGER NOT NULL CHECK (subtotal_paisa >= 0),
  discount_paisa INTEGER NOT NULL DEFAULT 0 CHECK (discount_paisa >= 0),
  additional_charges_paisa INTEGER NOT NULL DEFAULT 0 CHECK (additional_charges_paisa >= 0),
  total_paisa INTEGER NOT NULL CHECK (total_paisa >= 0),
  notes TEXT,
  idempotency_key TEXT,
  created_at TEXT NOT NULL,
  posted_at TEXT,
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, document_number),
  UNIQUE (owner_id, idempotency_key),
  FOREIGN KEY (owner_id, customer_id) REFERENCES customers(owner_id, id)
) STRICT;
CREATE INDEX sales_invoices_customer_date ON sales_invoices(owner_id, customer_id, invoice_date);

CREATE TABLE sales_invoice_lines (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  invoice_id TEXT NOT NULL,
  product_id TEXT,
  description TEXT NOT NULL CHECK (length(trim(description)) > 0),
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
  unit TEXT NOT NULL,
  unit_rate_paisa INTEGER NOT NULL CHECK (unit_rate_paisa >= 0),
  line_total_paisa INTEGER NOT NULL CHECK (line_total_paisa >= 0),
  FOREIGN KEY (owner_id, invoice_id) REFERENCES sales_invoices(owner_id, id),
  FOREIGN KEY (owner_id, product_id) REFERENCES products(owner_id, id)
) STRICT;
CREATE INDEX sales_invoice_lines_invoice ON sales_invoice_lines(owner_id, invoice_id);

CREATE TABLE purchase_bills (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  supplier_id TEXT NOT NULL,
  document_number TEXT NOT NULL,
  purchase_date TEXT NOT NULL,
  due_date TEXT,
  status TEXT NOT NULL CHECK (status IN ('draft', 'posted', 'void', 'reversed')),
  received_at TEXT,
  subtotal_paisa INTEGER NOT NULL CHECK (subtotal_paisa >= 0),
  discount_paisa INTEGER NOT NULL DEFAULT 0 CHECK (discount_paisa >= 0),
  additional_charges_paisa INTEGER NOT NULL DEFAULT 0 CHECK (additional_charges_paisa >= 0),
  total_paisa INTEGER NOT NULL CHECK (total_paisa >= 0),
  notes TEXT,
  idempotency_key TEXT,
  created_at TEXT NOT NULL,
  posted_at TEXT,
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, document_number),
  UNIQUE (owner_id, idempotency_key),
  FOREIGN KEY (owner_id, supplier_id) REFERENCES suppliers(owner_id, id)
) STRICT;
CREATE INDEX purchase_bills_supplier_date ON purchase_bills(owner_id, supplier_id, purchase_date);

CREATE TABLE purchase_bill_lines (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  purchase_bill_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  description TEXT NOT NULL CHECK (length(trim(description)) > 0),
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
  unit TEXT NOT NULL,
  unit_rate_paisa INTEGER NOT NULL CHECK (unit_rate_paisa >= 0),
  line_total_paisa INTEGER NOT NULL CHECK (line_total_paisa >= 0),
  FOREIGN KEY (owner_id, purchase_bill_id) REFERENCES purchase_bills(owner_id, id),
  FOREIGN KEY (owner_id, product_id) REFERENCES products(owner_id, id)
) STRICT;
CREATE INDEX purchase_bill_lines_bill ON purchase_bill_lines(owner_id, purchase_bill_id);

CREATE TABLE customer_payments (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  customer_id TEXT NOT NULL,
  document_number TEXT NOT NULL,
  payment_date TEXT NOT NULL,
  amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('JazzCash', 'Bank Transfer', 'Easypaisa', 'Cash')),
  reference_number TEXT,
  notes TEXT,
  status TEXT NOT NULL CHECK (status IN ('posted', 'reversed')),
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, document_number),
  UNIQUE (owner_id, idempotency_key),
  FOREIGN KEY (owner_id, customer_id) REFERENCES customers(owner_id, id)
) STRICT;
CREATE INDEX customer_payments_customer_date ON customer_payments(owner_id, customer_id, payment_date);

CREATE TABLE supplier_payments (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  supplier_id TEXT NOT NULL,
  document_number TEXT NOT NULL,
  payment_date TEXT NOT NULL,
  amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('JazzCash', 'Bank Transfer', 'Easypaisa', 'Cash')),
  reference_number TEXT,
  notes TEXT,
  status TEXT NOT NULL CHECK (status IN ('posted', 'reversed')),
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, document_number),
  UNIQUE (owner_id, idempotency_key),
  FOREIGN KEY (owner_id, supplier_id) REFERENCES suppliers(owner_id, id)
) STRICT;
CREATE INDEX supplier_payments_supplier_date ON supplier_payments(owner_id, supplier_id, payment_date);

CREATE TABLE customer_payment_allocations (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  payment_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL,
  amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
  created_at TEXT NOT NULL,
  UNIQUE (owner_id, payment_id, invoice_id),
  FOREIGN KEY (owner_id, payment_id) REFERENCES customer_payments(owner_id, id),
  FOREIGN KEY (owner_id, invoice_id) REFERENCES sales_invoices(owner_id, id)
) STRICT;

CREATE TABLE supplier_payment_allocations (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  payment_id TEXT NOT NULL,
  purchase_bill_id TEXT NOT NULL,
  amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
  created_at TEXT NOT NULL,
  UNIQUE (owner_id, payment_id, purchase_bill_id),
  FOREIGN KEY (owner_id, payment_id) REFERENCES supplier_payments(owner_id, id),
  FOREIGN KEY (owner_id, purchase_bill_id) REFERENCES purchase_bills(owner_id, id)
) STRICT;

CREATE TABLE customer_ledger_entries (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  customer_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('opening', 'invoice', 'payment', 'credit_adjustment', 'debit_adjustment', 'reversal')),
  debit_paisa INTEGER NOT NULL DEFAULT 0 CHECK (debit_paisa >= 0),
  credit_paisa INTEGER NOT NULL DEFAULT 0 CHECK (credit_paisa >= 0),
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  CHECK ((debit_paisa > 0 AND credit_paisa = 0) OR (credit_paisa > 0 AND debit_paisa = 0)),
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, source_type, source_id, entry_type),
  FOREIGN KEY (owner_id, customer_id) REFERENCES customers(owner_id, id)
) STRICT;
CREATE INDEX customer_ledger_chronology ON customer_ledger_entries(owner_id, customer_id, occurred_at, id);

CREATE TABLE supplier_ledger_entries (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  supplier_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('opening', 'purchase', 'payment', 'debit_adjustment', 'credit_adjustment', 'reversal')),
  debit_paisa INTEGER NOT NULL DEFAULT 0 CHECK (debit_paisa >= 0),
  credit_paisa INTEGER NOT NULL DEFAULT 0 CHECK (credit_paisa >= 0),
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  CHECK ((debit_paisa > 0 AND credit_paisa = 0) OR (credit_paisa > 0 AND debit_paisa = 0)),
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, source_type, source_id, entry_type),
  FOREIGN KEY (owner_id, supplier_id) REFERENCES suppliers(owner_id, id)
) STRICT;
CREATE INDEX supplier_ledger_chronology ON supplier_ledger_entries(owner_id, supplier_id, occurred_at, id);

CREATE TABLE production_records (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  product_id TEXT NOT NULL,
  batch_number TEXT NOT NULL,
  production_date TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
  notes TEXT,
  status TEXT NOT NULL CHECK (status IN ('posted', 'reversed')),
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, batch_number),
  UNIQUE (owner_id, idempotency_key),
  FOREIGN KEY (owner_id, product_id) REFERENCES products(owner_id, id)
) STRICT;

CREATE TABLE stock_movements (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  product_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('opening', 'purchase_receipt', 'production_output', 'sales_dispatch', 'sales_return', 'purchase_return', 'adjustment', 'damage', 'reservation', 'reservation_release', 'reversal')),
  quantity_delta_milli INTEGER NOT NULL CHECK (quantity_delta_milli <> 0),
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, idempotency_key),
  FOREIGN KEY (owner_id, product_id) REFERENCES products(owner_id, id)
) STRICT;
CREATE INDEX stock_movements_product_date ON stock_movements(owner_id, product_id, occurred_at, id);

CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  customer_id TEXT NOT NULL,
  document_number TEXT NOT NULL,
  order_date TEXT NOT NULL,
  required_delivery_date TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'ready', 'dispatched', 'completed', 'cancelled')),
  notes TEXT,
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, document_number),
  UNIQUE (owner_id, idempotency_key),
  FOREIGN KEY (owner_id, customer_id) REFERENCES customers(owner_id, id)
) STRICT;

CREATE TABLE order_lines (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  order_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
  unit TEXT NOT NULL,
  unit_rate_paisa INTEGER NOT NULL CHECK (unit_rate_paisa >= 0),
  line_total_paisa INTEGER NOT NULL CHECK (line_total_paisa >= 0),
  FOREIGN KEY (owner_id, order_id) REFERENCES orders(owner_id, id),
  FOREIGN KEY (owner_id, product_id) REFERENCES products(owner_id, id)
) STRICT;

CREATE TABLE document_sequences (
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  document_type TEXT NOT NULL,
  next_value INTEGER NOT NULL CHECK (next_value > 0),
  PRIMARY KEY (owner_id, document_type)
) STRICT;

CREATE TABLE idempotency_keys (
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  operation TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  response_json TEXT,
  record_type TEXT,
  record_id TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, operation, idempotency_key)
) STRICT;

CREATE TABLE reversals (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  original_record_type TEXT NOT NULL,
  original_record_id TEXT NOT NULL,
  reversal_record_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (owner_id, original_record_type, original_record_id),
  FOREIGN KEY (owner_id) REFERENCES owners(id)
) STRICT;

CREATE TABLE audit_events (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  operation TEXT NOT NULL,
  record_type TEXT NOT NULL,
  record_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata_json)),
  UNIQUE (owner_id, id)
) STRICT;
CREATE INDEX audit_events_chronology ON audit_events(owner_id, occurred_at, id);
