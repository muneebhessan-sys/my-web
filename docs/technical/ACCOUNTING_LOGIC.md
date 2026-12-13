# AMS Works Accounting Logic

Status: sales invoice, purchase bill, customer receipt, and supplier voucher
posting are implemented as atomic backend workflows; purchase receiving,
balances, reversals and client integration remain outstanding.

## Currency and quantity representation

The new database schema stores financial amounts as integer paisa and quantities
as integer thousandths. Payment API routes reject malformed, negative, unsafe, or imprecise integer
paisa amounts rather than silently coercing them.

## Target ledger signs

- Customer receivable: invoice/opening debit increases receivable; payment or
  credit adjustment credit decreases it.
- Supplier payable: purchase/opening credit increases payable; supplier payment
  or debit adjustment debit decreases it.
- Current balance is the sum of posted ledger debits less credits for that
  party; it must not be sourced solely from a mutable balance field.
- Allocation does not change the total payment; it assigns some/all of that
  payment to an outstanding invoice/purchase bill.
- An unallocated remainder stays as customer credit or supplier advance.
- A customer receipt posts one credit entry for the full receipt amount.
- A supplier voucher posts one debit entry for the full payment amount.
- Payment, allocations, ledger entry, audit event, and idempotency response are
  written in one `BEGIN IMMEDIATE` transaction.
- Allocation validation requires a posted document for the same party and
  prevents allocations above current outstanding amount.

## Target formulas

- Sales invoice line total = quantity × unit rate, rounded to the nearest paisa
  with half-paisa ties rounded up using integer arithmetic.
- Invoice total = line subtotal − discount + additional charges.
- Customer amount due = opening/previous receivable + posted invoices − posted
  payments/credits.
- Supplier payable = opening/previous payable + posted purchases − posted
  payments/debits.
- Available stock is derived from valid stock movements and reservations.

## Current implementation gap

The web PWA still calculates with JavaScript `Number`, writes mutable
`customerBalance`/`supplierBalance`, embeds customer money received in invoices,
and represents supplier payments with a synthetic line in the bills array.
Those are legacy behaviors, not the target accounting engine. The new API
routes are not connected to the web or Android clients. Sales invoices/receipts
and purchase bills/vouchers are tested together, but purchase receiving,
opening entries, balance queries, oldest-first allocation, reversal,
concurrency testing, and complete customer/supplier sequences are outstanding.
