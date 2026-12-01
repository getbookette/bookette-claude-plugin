# 6. Assign the ledger ids and build the books

`node <skill>/dist/scripts/pipeline.js build <workspace>` assigns ids to `out/ledger.json` (past the confirmed and held ids, rewriting any cite to the assigned id), spells question keys, builds `out/books.json`, then runs the step-8 check, stopping at the first stage that fails. It rewrites the `out/` files into canonical form, so re-read a file after a build before editing it. Run it again after any ledger change, before anything cites the new ids. Never edit `books.json` or read it back; act on the verdict. A verdict whose only problem is the missing `out/summary.json` is expected here: step 7 writes it last.

The verdict's `actions` rows are what you must act on, once the build passes:

- `missing_rate`: write the `missing_rules_data` finding (step 7) for each location.
- `method_comparison`, `vehicle_split`, `missing_rules_data` (naming the asset), `prior_accumulated_mismatch` (the books keep the schedule's figure): a finding of that kind (step 7).
- `personal_property`: a `note` naming the asset and its class in words (`5-year property`), saying the register books nothing for it and the method is the accountant's; never a missing rule.
- `rental_use`: the `fair_rental_days` finding.
- `missing_receipt`: a `missing_receipt` finding naming what the regular home office reading lacks.

**A location the tables cannot rate.** A location naming no state or country, or a day no window covers, prices no per diem: write one `missing_rules_data` finding per location citing `trip:<key>` (step 7) — `The per diem rate for Osaka for the trip from 2026-04-18 to 2026-04-19 is not in the rules data.` The `missing_rate` row keeps printing and the build passes with it. Never use a remembered rate or write a per-diem figure yourself.

A `no <currency> rate on <date>` line needs nothing from you: the build lists it unpriced. Never look up or compute an exchange rate.
