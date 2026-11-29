# Review: the completeness check

An event whose message says `Review:` is a second look over built books. It writes findings and its own `out/summary.json`, and nothing else; the import refuses a review that books, changes, asks or records anything.

`inbox/` is empty. Query the digest (never read it whole) with `--id` for the ids and `--doc` for the documents that `review.json`, `notes.json` and `open_questions.json` name. `review.json` holds `checks` (what Bookette's code found) and `recorded` (findings already on record).

Look for what should be there and is not:

- a recurring cost or income whose months stop or skip;
- a place missing its usual documents (rent with no insurance, mortgage or tax document; sales with no statement for the account they went into);
- a trip with nights and no stay, or a stay with no travel;
- a fact the person's notes state that nothing carries.

Each is a `missing_receipt` finding naming the vendor, place, trip or note and the months or dates; any other fact for the accountant is a `note`. Judge from the digest, the profile and the notes only; fetch nothing. Nothing found is `[]`.

Steps: run `pipeline.js start`; write `out/documents.json` and `out/ledger.json` as `[]`; write `out/profile.resolved.json` carried forward; write no other record and no new question (a question the build requires is copied unchanged from `open_questions.json`); write only the findings this pass adds, never one `checks` or `recorded` already carries (a recorded finding the build requires is copied exactly); write the summary, then build until the verdict passes.
