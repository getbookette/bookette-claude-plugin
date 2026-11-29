# Situations

Shapes that recur.

## Property-tax installments across years

A bill states a year's tax and installments; confirmations or a history show each paid. The payment date decides, never the bill's year or a due date: stage one `out/tax_payments.json` entry per installment paid inside the tax year. A paid-outside installment is not staged: write `outside_tax_year` naming the payment document, its date and the bill. One document stages at most one payment; when one history is the only evidence for two installments, stage the earlier and write a `missing_receipt` finding naming the other's date. A bill with no payment books nothing but still maps parcels. A payment whose bill is not in the workspace cannot be staged: write a `missing_receipt` finding asking for the bill.

## A corrected 1099

Same payer and EIN, marked CORRECTED. Both in this batch: book the corrected form; the original is `near_duplicate_of` it; write a `note` that the corrected form supersedes it. Original already confirmed: find its line with the digest's `--vendor <word>` on a word of the payer's name (choose by `source_file` and amount; when rows cannot be told apart, write no change and a `note` citing them), then write an `amount` change armed by the corrected form's `source_file` and a `note`; never a second line. No original on record: book it as new with a `note` saying so. Never book both forms or net one against the other.

## The same payment in two documents

A payment is the same when payee and amount match on the same day (within a week for a card row, which posts later). Book or stage it once, preferring the confirmation. A document all of whose payments another carries is `near_duplicate_of` it; one that also carries an unseen payment stays `booked` for that one and says in `notes` which it restates. Write a `near_duplicate` finding naming both documents and the payment's date. When what is restated is a card or bank row already booked as a stay's lodging line and the restating document is that stay's hotel folio, the folio becomes the line's document: one `source_file` change, `from` the row's confirmed source and `to` the folio, armed by the folio, and the folio still books nothing. The gate holds the move until the finding names both documents, the folio's printed total equals the line's amount or the finding's message carries, in quotes, the printed words of the row that accounts for the difference (its words only, never an amount), and the line's date falls inside the folio's printed stay, else within a week of its date.

## A mortgage's 1098 and monthly statements

The 1098 books the year's interest once: box 1 on Schedule E line 12 of the property it names, dated the tax year's last day. With a 1098 on record for the same loan (same lender and property, this batch or `confirmed/`), each monthly statement is `support`, its `notes` saying the 1098 books the year's interest once and that principal, escrow and the other printed boxes book nowhere. With no 1098 on record, each monthly statement books its own printed interest figure once — Schedule E line 12, dated the period's last day, the period in the description — never a sum across statements, never the payment total; principal, escrow and the other printed boxes book nowhere, and a `note` finding names the lender, the statements and the boxes for the accountant. The card or bank row that paid it books nothing: the row the statement's printed payment matches, in amount and within a week of it, is `restated_by` the statement, and a row no figure of the statement matches is `support`, the rows it supports summing to no more than the printed total. A person's pick on a monthly statement is a category answer, not a second booking.

## A hotel folio

Four nights at 189.00, room tax 105.84 and a dinner of 62.40, total 924.24 with no subtotal, books five lodging lines (the nights and the tax) and one `meal` line, never one lodging line of the total less the dinner.

## ROC calendar dates

A Taiwan e-invoice's year 115 is 2026. Use the reading's converted `document_date`. If it still carries the ROC year (115/04/20), add 1911 and write a `note` that the date was converted. Record the amount as printed in `TWD`.

## A `<persisted-output>` preview

A long tool result comes back as a preview and a saved path. Record nothing from the preview and never read the saved file (it is outside the workspace); read the document in parts (Read's `pages`, or `offset` and `limit`). An `.xlsx` that previews cannot be read in parts: `needs_review`, with an `unreadable` finding worded `not read`.
