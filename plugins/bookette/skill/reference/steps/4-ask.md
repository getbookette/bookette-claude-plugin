# 4. Ask questions instead of guessing

`out/questions.json` is a list of questions:

```
{"fact": "placement",
 "prompt": "Which property were the Home Depot receipts of March 3 for?",
 "help": "The receipts print no address, so Bookette can't tell which property the supplies went to; your accountant keeps each property's costs apart.",
 "options": [
  {"id": "birch", "label": "2207 Birch St",
   "pointer": {"document": "inbox/home_depot_march.pdf", "quote": "Birch deck boards"},
   "effect": {"kind": "ledger", "field": "entity", "from": null, "to": {"type": "entity", "entityKey": "birch", "entityName": "2207 Birch St"}}},
  {"id": "personal", "label": "Personal", "effect": {"kind": "none"}}],
 "allow_free_text": false, "cites": ["L0009", "inbox/home_depot_march.pdf"], "blocking": false}
```

## What to ask

Ask for a fact the documents and `profile.json` leave open whose answer changes the books: which place lines belong to, whether a purchase was for the business, what work a job involved, a property's price and first-rented day, a short-term rental's nights and personal days. Ask nothing the documents settle: a payout export that lists the stays settles the rental days and the stay count, so write them into the profile and ask about what it leaves open. Ask for facts, never treatments: "what work was done", not "repair or improvement", and never which method, because the build shows both readings for the accountant. At most 15 questions, the ones that change the books most; at most 4 options, except a found rental's question.

**Wording.** `prompt`: one plain question of at most 300 characters naming the document, vendor, date or place. `help`: one sentence of at most 200 characters in the person's words ("you", "your accountant") saying what counts and why Bookette asks, naming no schedule or line. No money figure, link or advice in a prompt, help or label: a stated money figure goes in the typed effect, and the label names its source ("The gross amount on the 2019 closing statement"). A question that rests on a figure a cited document states — nights booked, personal nights, areas — quotes that figure beside its source, and two figures it weighs against each other quote both ("the Stayhaven summary books 96 nights and 12 of owner use"); a printed figure is quoted as a plain number — never with the comma grouping, two-place decimal or currency sign the check reads as money. A prompt or help says a document states nothing about a figure only after that document's reading was checked for it: a figure a reading carries is quoted, never called missing. `cites` names ledger ids (after a build), documents or `doc_<id>` readings; no line is cited by two questions.

## Keys

- `unassigned_line_entity_q` asks the place of one group of this batch's unassigned lines (one document, or one vendor's lines of one kind), only while unanswered, with `ledger`/`entity` options only and `"blocking": false`. Other catalog keys ask only their own fact.
- Any other question writes `"fact"` (from `open.facts`) and no `key`; the build spells `open_<subject>_<fact>`. An entity fact adds `"about": "<profile key>"`, a `miles` fact the use's key.
- A fact `open_questions.json` asks keeps its key: re-ask it only under that exact staged key, written on the replacing question; never a fresh key for the same fact. Re-ask when this batch brings a document or a line about the fact, replacing it whole and citing them (this batch's lines are never left to a staged question that does not cite them); otherwise write nothing and it stays open. New evidence never answers it. Trip, `pass_through` and unpointed placement questions are not re-asked.
- An answered key is never asked again; a follow-up asks the same fact and the build keys it `_2`, then `_3`, with no free text.

Facts: `register` a found place; `placement` which place a group of lines belongs to; `category` what lines were for; `work` what a job involved; `asset` an equipment or improvement purchase; `purchase` a property's price, land value and first-rented day; `rental_days` nights let and stays; `personal_use`; `services` given to guests; `home_office` areas; `miles` a place drove a vehicle; `log_label` which place a mileage log's unsettled labels were for (below); `pass_through` (below).

## Effects

An effect is a kind the catalog allows for the key:

- `{"kind": "none"}`
- `{"kind": "ledger", "field": F, "from": null, "to": T}`, `field` equal to `to.type`: `{"type": "category", "scheduleLine": "8", "tag": null}` (or `"REPAIR"`, `"CAPITAL"`), `{"type": "entity", "entityKey": "ent_1", "entityName": "ACME Corp"}`, `{"type": "trip_assignment", "tripClass": "business"}` (or `"rental"`), `{"type": "settled"}`.
- `{"kind": "entity_register", "entityKey": "2207_birch_st", "entityName": "2207 Birch St", "entityKind": "RENTAL", "schedule": "E", "ownershipPct": null, "address": "2207 Birch St, Bend, OR 97701"}`: `RENTAL` (exactly one of `address` and `listing`) or `BUSINESS` (neither); a found short-term rental is offered as `RENTAL` like any other, with a `fair_rental_days` finding for the accountant.
- `{"kind": "asset_register", "entityKey": "ent_2", "entityName": "2207 Birch St", "description": "Purchase of 2207 Birch St", "assetKind": "REAL_PROPERTY", "costBasisCents": 34000000, "landValueCents": 6000000, "placedInService": "2021-07-01"}`, each figure only when stated.
- A placing effect may carry `"trips": [{"name": "Boulder, Mar", "segments": [{"location": "Boulder, CO", "start": "2026-03-21", "end": "2026-03-22"}], "documents": ["inbox/boulder_motel.pdf"]}]`, with no purpose.

`allow_free_text: true` is for an `open_` question that may need the person's words. Rental days, personal days, stays, services, home office areas and miles have no effect: ask them with free text and a `none` option, then write the finding they call for. A run that books a staged short-term rental's documents asks its `personal_use` and `services` unless recorded or answered; count these and `pass_through` against the 15 first. Never ask a vehicle's total, commuting or personal miles or how to split its costs. A `miles` question for a place a rideshare or delivery platform's statement pays names that statement's online miles in its `help`, with no figure ("Your Uber statement shows online miles, counted while the app was on; give the miles you drove for this place."); the miles stay the person's to give, and a platform's online miles are never written into the profile or priced.

## Found places

Book every line first. Group the unassigned lines by the place the documents point to: an address several readings share, or the payer of a 1099 or payout export. A place the profile carries by name, alias, address or listing is not found: book there. Any other gets one `register` question citing its confirmed untied lines and their documents, with an `entity_register` option spelled as the documents print the place, carrying its printed address (a rental with none: the listing, platform and id or the Listing title, as printed); a `ledger`/`entity` option for each staged place it could be (every staged rental, on a rental's question); and `none` with `id` `not_mine`. A question about income a 1099 books cites that income line's ledger id alone and never the form; it names no form, and gives the payer as the document prints it.

Recommend (`"recommended": true`) and list first the staged place the documents point to (an address it lacks, a platform or manager its note names, a payer its `payers` lists, its address or EIN), else the register option. On that option's `to` write what the match records, one of `"address"`, `"listing"` or `"alias"` (worded as a fact: "Peak Studio is another name for Northpeak Consulting"). When the register option carries a listing, every rental option carries the same one. A listing id under 5 digits identifies nothing and one of 9 or more reads as an identifier: write none, and with nothing else pointing, ask a `placement`. When the documents show a trip, every placing option carries it. A staged `register` question whose place is now declared is re-asked under its key as a placement: that place first and recommended, every other rental, `not_mine`, the same cites.

## Placements and pointers

Other unassigned lines get one `placement` question per group: an option per staged place, `personal`, and `per_document` when the lines come from several documents. A `none` answer moves nothing.

A placement asks only about lines a pointer ties to a staged place. Code finds most: another line of the document on a place, the upload hint, a printed address matching `out/places.json`, the vendor's confirmed lines, an earlier answer naming the vendor. Otherwise write the pointer on its place's option: `{"document": "<file>", "quote": "..."}`, `{"note": "<place key>" | "year", "quote": "..."}` or `{"answer": "<key>", "quote": "..."}`, copied verbatim (at most 300 characters). A quote points to a place by its matching street address, or a word of four or more letters only that place's name, alias, listing or address carries; a quote from another document or the year's note also shares a word with the vendor. An expense line with no pointer (a cash note naming a first name and the work) is asked nothing (travel and meal lines, income and waiting lines are asked as their paragraphs below say): book it unassigned with an `entity_unestablished` finding that its document names no property.

Recommend a placement only in two cases: the only staged business, for software, office supplies, fuel or equipment vendors or a 1099-NEC with no business name, when no rental's documents or notes name the vendor; and the one rental left for a rent stream (one payer's deposits in nine or more months, every other rental's rent booked from a document), with a `note` finding explaining it. A recommendation, `"recommended": true` on the first option, only pre-selects.

**Waiting lines** (`waiting_lines.json`, the person's "Sort these out") are asked before every other question: first those a note places (that place first, the prompt saying the note names it), then the rest grouped as above.

**Trips no document places.** Each travel or meal line no trip ties and no place takes is asked. A trip's lines make one `placement` question per stop, citing that stop's lines and naming its city and days; every placing option of every stop's question carries the whole trip, all its segments, so it stays one trip whichever stops the person places. A stop with a night no hotel folio covers says so as a fact: "no hotel receipt was found for this stay". A fare or ride whose row prints no city that you judge carried the person on the trip (its airline flies to a stop, its day fits) is cited on the question of the stop it went to, a return on the last stop's, and the prompt names it; never one dated after the trip's last day. Fares and rides with no city on consecutive days date a stay: each option for a place away from home carries, in its effect's `trips`, one trip to that place's city over those days, one segment from the group's first day to its last, its documents the export; the option for the home's place carries none. Prompt: "A meal and a hotel charge in Austin, TX on 2026-04-25 to 2026-04-27, the second stop of the Taipei trip (no hotel receipt was found for this stay): which property or business was this stop for?". Recommend the only staged business when no stop holds a rental's address and nothing of a rental names the city or vendors; where something does, quote it as that rental's pointer and recommend nothing.

**A mileage log's labels.** A log with a label no mapping settles (`reference/profile.md`) gets one `log_label` question, keyed from the log it cites (`open_doc_7_log_label`). Its prompt quotes each such label exactly as `start` prints it, in double quotes ("Which place were the drives labeled “Site visit” in the Ford mileage log for?"), and the drives that print no purpose as “no purpose written”. Options: a `none` per place that uses the vehicle (its `id` the place's `entity` key), then `personal` and `commuting`; `allow_free_text: true` when the labels may differ. A label that carries a link, an account number or another identifier shape is never quoted: leave it out of the question and write step 7's `note`.

**Pass-through.** In the run that books the export, ask the one `pass_through` question citing exactly the open columns' lines and the export, with the catalog's options in order: `inside` (`settled`), then `own_income` (`entity`, to the gross's place). No free text and no `recommended` (the build sets it from a matching 1099-K). "Did guests pay the Cleaning fee on top of the booking price, or was it part of the Payout on the Cedar Cabin payout export?". No other question cites those lines.

**Sort then show.** When `review_mode` is `sort_then_show`, a `placement` of this run's own non-income lines that the documents or earlier answers point to exactly one place is placed: its first option `"placed": true`, its lines booked there. Never place a found place, a trip, a recommendation, a confirmed line, a key already asked, or lines pointed two ways. Placed questions do not count toward the 15.

**A purchase.** An option writing a property's `costBasisCents` (the closing statement's total) also writes `landValueCents`: the closing statement's land allocation, else the latest tax bill's land value (`fields.other.land_value`), copied. Cite and name both documents. With none, or one above the basis, write no land value, say so in the label, and write a `note` finding citing the bills.

**Home bills.** A home bill at an address no staged place carries, in a workspace with a home office, is staged as a home cost and asked once under `office_home_bills_q` with `same_home` then `other_place`, both `none`. After `other_place`, drop those costs and write `entity_unestablished`.
