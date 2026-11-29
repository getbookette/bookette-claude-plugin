# 3. Propose line items

`out/ledger.json` is a list of lines; never write an `id` (the build assigns it):

```
{"source_file": "inbox/plumber_invoice.pdf", "date": "2026-02-17", "vendor": "Mile High Plumbing",
 "description": "Kitchen drain repair", "kind": "expense", "amount": "412.00", "currency": "USD",
 "entity": "birch", "schedule": "E", "line": "14", "trip": null, "meal": false, "tag": "repair",
 "confidence": "high", "status": "confirmed"}
```

`kind` is `expense`, `income` or `income_reduction`; `line` is a line of its schedule in `schedule_lines.json`; `tag` is `repair` or `capital` only when the document says so; optional `vehicle` (a vehicle key, for fuel, service, insurance or a loan payment; never parking or tolls) and `answer_keys`. `status` is `confirmed`, `flagged` (the reading needs a look) or `unclassified`; the next run holds the last two, and no question can ask about them. A line with no place is `confirmed` whenever an answer should place it.

## Each line

- **Place.** A line the documents tie to a staged place books there. Otherwise `entity` is `null`, with a schedule and line still chosen from its description, and step 4 asks. Timing never places a line: a document dated beside a trip or another place's document is not thereby that place's.
- **Date** is the day the money moved; a service period goes in `description`. A folio books on the day it settles (its payment line, else departure). A 1099 or 1098 books on the tax year's last day. A line outside the tax year is still written; the build lists it.
- **Amount** is a figure the document prints, as a decimal string in its currency; never convert. A folio's lodging is its total when it charges only room and tax, else its room-and-tax subtotal, else each charge; dining is a `meal` line. A printed zero books nothing.
- **Currency.** With none printed, write `USD` and say so in `notes` when the vendor, addresses and figures are US ones. When the document names a place abroad, prints another currency, or falls in a trip abroad, book nothing, mark it `needs_review` and write a `note` finding that its currency is not printed.
- **Category** is the line that fits what the document says was bought, by the labels and `line_notes` of `schedule_lines.json`; a vendor's name alone decides nothing, and a cost of the home stays a home cost (below). A `correct_category:` answer binds.
- **Income.** 1099-NEC, -MISC and -K income books to its business; other 1099s are `listed_only`. A refund to a customer is Schedule C line 2, `income_reduction`, positive; other non-sales income line 6. Goods for resale and materials book to lines 36 to 39, never line 4.
- **K-1.** Books nothing: `schedule_k1`, `support`, `fields` `vendor_or_payer`, `tax_year` and `form_boxes` keyed by number and code as printed (`"13 code W": "-1210"`), never by label. No line, question or finding about it.
- **Meals** carry `"meal": true`; a trip is named by its `key`.

## Card and bank exports

Book one line per business transaction; personal rows and transfers between the person's accounts book nothing. Each export booked row by row gets an `out/export_rows.json` entry, rows counted from 1 in printed order:

```
[{"file": "inbox/chase_2026.csv", "rows": [{"row": 1, "disposition": "booked", "document": null},
  {"row": 2, "disposition": "restated_by", "document": "inbox/IMG_2041.png"}],
  "table": {"header": ["Date", "Description", "Amount"], "columns": {"date": 0, "posted": null, "description": 1,
   "amount": 2, "debit": null, "credit": null, "balance": null, "currency": null, "account": null},
   "date_order": "MDY", "decimal_mark": ".", "money_out": "negative"}}]
```

`table` is only for an export with no staged reading (0-based columns; `amount`, or `debit` and `credit`). Dispositions: `booked`; `restated_by` (another document is this payment's evidence); `support` (a summing document such as a 1099 or a manager's statement covers it; give it its printed `fields.total`); `personal`; `transfer`; `foreign`. A row is restated only by a document of the same merchant at the row's exact amount within seven days of the row's date (`AMZN Mktp US*2K3` is Amazon.com; `SQ *` and `TST*` are point-of-sale prefixes): equal cents from two merchants are two payments, and a form or a purchase receipt never restates a refund.

**A code-read payout statement** (`fields.platform_statement`): run `platform_statement.js <workspace> <doc-id>` and book each figure once as printed, the platform as vendor. Gross, pass-through, incentive and refund figures are `income`; fee, seller-remitted tax and withholding `expense`; deposit, traveler fee, platform-remitted tax and net nothing. If the script refuses the grid, book the page as an ordinary export and write a `note` asking for a re-read.

**A payout export you read** books its gross once as income and each fee as an expense. A pass-through column (a cleaning fee) is its own income only when the page shows it outside the income column, and nothing when it shows it inside. Otherwise it is open, and arithmetic never settles it. If the gross books to exactly one staged place, book each open figure as `income` with `entity` `null` and ask the `pass_through` question (step 4). Otherwise book the gross only and write a `note` naming the document and its open columns, citing the gross lines; no later run can ask.

When a document's placed income books to one place while other income from the same vendor waits for a place, write a `note` naming the document and the waiting income, citing the placed lines.

## Places

Write `out/places.json` first: each staged entity's address in USPS Publication 28 standard form, or `null`:

```
{"birch": {"usps_standard": "2207 BIRCH ST", "city": "Bend", "region": "OR", "country": "US"}, "acme": null}
```

A printed address names a place when the reading's `usps_standard`, `city` and `region` match its entry; never by spelling rules of your own. A document also names a place by its name, an `aliases` or `listings` entry, or a payer in `payers`.

- `hint_entity` is where the person uploaded it: book there unless the document names another of their places, then leave `entity` `null`.
- `attach_to` a trip: book with `trip` `null` (the importer ties it). `attach_to` a line: book nothing; it is `support`.
- A payout statement whose every listing id is one staged rental's books there. A Listing title of two or more words a rental carries is that rental's; a one-word title (`Airbnb Treehouse`) places nothing by itself. A title no rental carries that clearly means one rental books there, copied into `fields.listing_title`. When no rental fits, or two could, it is a found rental (step 4). Two rentals' listings, or two titles, on one statement place nothing. A `reserved_names` platform name (`Airbnb`) names no place.

## Trips

A trip is days away from the travel home in another city. Read its segments from the documents: an e-ticket's legs (a segment per stop), a folio's arrival and departure, or the days of receipts or a mileage log there, and write those days into the document's `fields` (`other.legs[].date`, `other.arrival`, `other.departure`, `other.travel_dates`): the check dates trips from them. Spell locations as `per_diem.json` does. Segments never share a day and stay in the tax year.

- One itinerary is one trip: a stop abroad followed within a week by another city, nothing back home between, is one trip.
- Tie (`trip`) this batch's travel lines and meals dated inside a segment in that city. A fare bought weeks before keeps `trip` `null`; never stretch a trip's days.
- A trip the person declared covers its days: tie its place's travel lines on those days to it, even rows printing no city, and record no other trip then.
- Fares and rides that print no city date no trip: `trip` `null`, a `missing_receipt` finding that the ticket would show the trip, and a question (step 4).
- A recorded trip carries `"travel": "flew"` when an `airline_receipt` is among its documents, and no other trip-log fact.
- `purpose_suggestions`, at most two `{"text", "document"}`: a few words naming the activity one trip document names (a registration, a contractor's invoice for the visit). A city, date, folio, fare or card row names none. A reading's `other.event` makes it `"event": true` with that text.

## Donations, home costs and tax payments

A document feeds the ledger or one of these, never both.

`out/donations.json`: `{"organization", "date", "amount", "currency", "form": "cash" | "non_cash", "goods_services_amount", "source_file"}`.

`out/home_costs.json`, one entry per stated home cost, whenever a home office exists or this batch shows one (an entity's `home_office`, a floor plan, lease, listing or appraisal):

```
{"source_file": "inbox/home_electric_2026.pdf", "date": "2026-12-31", "amount": "1560.00", "currency": "USD", "kind": "utilities", "use": "home"}
```

`kind`: `mortgage_interest`, `real_estate_taxes`, `insurance`, `rent`, `utilities`, `repairs`, `other`; `use`: `home` or `office`. Copy each stated figure: never sum, split a loan payment or record principal. The source is `booked`. A home cost inside an export with business rows is not staged: write `missing_receipt` asking for the bill.

`out/tax_payments.json`, one entry per property-tax payment:

```
{"payment_source": "inbox/county_april.pdf", "date": "2026-04-10", "amount": "1000.00", "currency": "USD", "bill_source": "inbox/county_bill.pdf",
 "parcels": [{"number": "41-822", "amount": "600.00"}, {"number": "52-118", "amount": "400.00"}], "covered_parcels": []}
```

Copy the bill's parcels exactly; empty `covered_parcels` means all. The build splits the payment; never divide. The bill's situs identifies the property, never a mailing address. The home office's tax bill is a home cost.
