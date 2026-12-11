# Wikibase update from `/doc/wikibase-editor` – test protocol

The Wikibase editor page loads one entity from exactly one Wikibase instance and can write the edits back:

| `?live=` | Instance | Host |
|----------|----------|------|
| `prod` (default) | PROD | `edit.sta.dnb.de` |
| `live` | LIVE | `sta.dnb.de` |

**Q11192 is the dedicated test entity** for real write tests (primarily on PROD). Its `P693` group (144 claims) is the reorder target, its three `P7` claims carry qualifiers (`qualifiers-order` `P693`, `P11`).

## How an update is written

1. The page keeps the raw `wbgetentities` entity (incl. `lastrevid`) as baseline. `lib/wikibase/build-edit-plan.ts` compares the editor state with it and derives:
   - **content changes** (main value, qualifier values, deleted qualifiers, also combined with a qualifier reorder) → one `wbsetclaim` per claim, GUID kept;
   - **statement reorder within a property** → from the first moved position to the end of the group all claims are removed and recreated in the new order, in **one atomic `wbeditentity`** call (new GUIDs only for that tail). New claims are sent before the removals so the property group keeps its position in the entity;
   - **qualifier reorder without any other change** → treated like a statement reorder: the tail is rewritten starting at that claim. Wikibase compares statements without regard to qualifier order, so a `wbsetclaim` that only changes the order is accepted as "no change" and nothing is stored (see scenario D);
   - deleted / new statements → part of the same `wbeditentity` call.
2. `POST /doc/api/wikibase/{prod|live}/update` re-reads the entity and refuses with **409** if `lastrevid` differs from the loaded revision. Every write carries `baserevid` (chained) and `assert=user`.
3. Authentication: the user logs in from the page (MediaWiki `clientlogin` via `/doc/api/wikibase/{instance}/login`). The wiki session cookies are stored AES-GCM encrypted in the httpOnly cookie `wb_session_{instance}` (path `/doc`). Production (`npm run start` and `docker-compose.prod.yml`) requires `WIKIBASE_SESSION_SECRET` in `.env`; setup is in the README section "Wikibase editor session secret". `npm run dev` falls back to a built-in key when the variable is unset.
4. The Update button appears in the middle of the top bar as soon as the plan contains operations. Its dialog names instance + host, entity, base revision, user and the planned operations; LIVE additionally requires typing `LIVE`.

## Automated tests

`npx jest --ci lib/wikibase __tests__/api __tests__/components`

| Suite | Covers |
|-------|--------|
| `lib/wikibase/serialize-datavalue.test.ts` | string / external-id / url / item / property values, invalid ids, unsupported datatypes |
| `lib/wikibase/build-claim.test.ts` | parser honours `qualifiers-order`; unchanged claim round-trips; value / qualifier value / qualifier order / qualifier deletion; references and rank kept |
| `lib/wikibase/build-edit-plan.test.ts` | Q11192 fixture: two content changes → 2× wbsetclaim; qualifier reorder only → tail rewrite, with value change → wbsetclaim; P693 move #4→#1 → tail from #1; swap of the last two → tail of 2; combined content + reorder without double writes; delete / create; invalid values reported; payload order; plan validation |
| `lib/wikibase/execute-edit-plan.test.ts` | baserevid chaining, 409 before any write, partial-write reporting |
| `lib/wikibase/mw-client.test.ts` | clientlogin flow and cookie jar, anonymous detection, csrf + `assert=user`, badtoken retry, error → HTTP status mapping |
| `lib/wikibase/session-cookie.test.ts` | encryption round trip, tampering |
| `__tests__/api/wikibase.test.ts` | read route honours `live`; update route 405/400/401/409/200 and call sequence; `me` / `login` routes |
| `__tests__/components/wikibase-update-button.test.tsx` | button names instance + counts operations; confirm reminder with host; LIVE typed confirmation; login first; top bar center slot |

Fixture: `__tests__/fixtures/wikibase/Q11192.json` (PROD r196637, first 6 of 144 `P693` claims).

## Live test protocol (Q11192 on PROD)

Preparation: `npm run dev`, open `http://localhost:3000/doc/wikibase-editor?live=prod&entity=Q11192`, log in via "Anmelden" next to the instance tag (or via the Update button). For every scenario note base revision, resulting revision and the diff link from the success notification, and verify with

```
curl -s "https://edit.sta.dnb.de/w/api.php?action=wbgetentities&ids=Q11192&format=json"
```

After each scenario restore the original state (edit back in the page and update, or revert in the wiki history).

| # | Scenario | Expected |
|---|----------|----------|
| A | Change the main value of one `P7` claim and one `P7` qualifier value | 2 revisions via `wbsetclaim`, GUIDs unchanged |
| B | Reorder within `P693` (drag a claim up) | 1 `wbeditentity` revision; only the tail gets new GUIDs; order equals the UI; `P693` keeps its position between `P643` and `P7` |
| C | A + B in one update | `wbsetclaim` revisions followed by one `wbeditentity` |
| D | Reorder the qualifiers of the first `P7` claim | 1 `wbeditentity` revision rewriting `P7` from #1; stored `qualifiers-order` changed; `P7` claim order unchanged |
| E | Load Q11192, edit Q11192 elsewhere, then update | 409 "changed since it was loaded", nothing written |
| F | Not logged in / LIVE selected | Login dialog for the selected instance, no write; LIVE confirm stays disabled until `LIVE` is typed |

## Results

Run on 2026-12-07 on PROD as user `Bauert`, starting from r196637. Diffs: `https://edit.sta.dnb.de/w/index.php?diff=<to>&oldid=<from>`. Each scenario was checked with `wbgetentities` and the stored revision content (`prop=revisions&rvprop=content`) and restored afterwards; restores were sent through the same update route.

| # | Base → result | Operations | Verified | Restore |
|---|---------------|------------|----------|---------|
| A | r196637 → r360611 | 2× `wbsetclaim` (r360610, r360611): main value of `P7` #1 + its `P693` qualifier Q12048 → Q12072, main value of `P7` #2 | all GUIDs and their order unchanged; `qualifiers-order` kept | r360613 (2× `wbsetclaim`), GUIDs kept |
| B | r360613 → r360614 | 1× `wbeditentity` "reorder P693 from #141 (4 claims rewritten)": Q12048 dragged from #144 to #141 | `P693` still between `P643` and `P7`; GUIDs #1–#140 unchanged, #141–#144 new; order equals the UI | r360615 (tail of 4 rewritten back) |
| E | page on r360614, wiki on r360615 | none | dialog: "Konflikt: Q11192 changed since it was loaded (loaded r360614, now r360615)"; `lastrevid` stays r360615 | – |
| C | r360615 → r360617 | `wbsetclaim` r360616 (`P7` #1 value) + `wbeditentity` r360617 "reorder P693 from #142 (3 claims rewritten)" | GUIDs #1–#141 unchanged, 3 new; `P7` GUIDs kept; base revisions chained | r360619 (`wbsetclaim` + tail of 3) |
| D (1st run) | r360619 → r360619 | `wbsetclaim` with only the qualifier order changed | **no revision created**: Wikibase compares statements without regard to qualifier order and reports "no change". The stored revision kept `P693, P11`, while `wbgetentities` briefly returned a cached `P11, P693` | fixed in the plan builder (qualifier reorder only → tail rewrite); state made consistent again with `wbsetclaim` r360620 (value + order `P693, P11`, stored as sent) and r360621 (value back) |
| D | r360621 → r360622 | 1× `wbeditentity` "reorder P7 from #1 (3 claims rewritten)" | stored `qualifiers-order` of `P7` #1 is `P11, P693`; `P7` claim order unchanged; 3 new `P7` GUIDs | r360623 (tail of 3 rewritten back) |
| F | – | none | PROD without a session: Update opens "Im Wiki anmelden PROD" (edit.sta.dnb.de) first. LIVE (`?live=live`, Q11192 on sta.dnb.de is r229424): after login the dialog shows the red LIVE warning and the "LIVE" input; "Jetzt nach LIVE schreiben" stays disabled. Cancelled, LIVE still at r229424 | – |

Final state r360623 has the same labels, descriptions, claim content and claim order as r196637. GUIDs differ only for claims recreated by design: the last 4 `P693` claims and the 3 `P7` claims.

# Search and replace from `/doc/wikibase-search-replace`

The page replaces a text fragment in the **main values of datatype `string`** of all items and properties of one instance (same `?live=` switch, login and session cookie as the editor page). Qualifiers, references and other datatypes are not touched.

## How it works

1. `GET /doc/api/wikibase/{prod|live}/search-strings?q=<text>[&entities=Q1,P2]` runs `STRING_STATEMENT_SEARCH` (`bin/data/utils/sparql.ts`, case-sensitive `CONTAINS`, at most 5000 hits) against the instance's query service. Up to 50 entity ids can restrict the search.
2. The route re-reads every hit with `wbgetentities` (50 ids per call), so the preview is based on the current claim and `lastrevid` rather than the possibly lagging query index. Values that no longer contain the text are dropped. At most 2000 rows are returned; `truncated` is set when a limit was hit.
3. The page computes `value.split(search).join(replacement).trim()`. An empty replacement cuts the text out; a result that would be empty is flagged and cannot be selected. Rows can be deselected.
4. `lib/wikibase/build-replace-plan.ts` builds one plan per entity with one `wbsetclaim` per selected statement (GUID, rank, qualifiers, `qualifiers-order` and references kept) and `baseRevId = lastrevid`. The bulk Update button writes the entities sequentially through the existing update route, so the 409 check applies per entity. A 409 or other error is reported and the next entity is processed; a 401 stops the run. After closing the dialog the search runs again.

## Automated tests

| Suite | Covers |
|-------|--------|
| `lib/wikibase/build-replace-plan.test.ts` | replace / cut-out, empty-result detection, claim keeps GUID, rank, qualifiers and references, one plan per entity with `baseRevId` |
| `__tests__/api/wikibase.test.ts` (search-strings) | 405 / 400 (too short, invalid entity ids, unknown instance); escaping and entity filter in the SPARQL query; statement IRI → GUID; hits the wiki no longer has are dropped; 502 when SPARQL fails |
| `__tests__/components/wikibase-bulk-update-button.test.tsx` | count badge, summary with entities / search / replacement, LIVE typed confirmation, sequential writes that continue after a 409 |

## Results

Run on 2026-12-11 on PROD as user `Bauert` with the entity filter Q11192, starting from r360762. Its `P7` statements `…$84BA2532…` ("Test GND-Umsetzung an Überschrift") and `…$BE5E34EE…` ("Test GND-Umsetzung mit Beispiel") are the targets. Every step was checked with `wbgetentities` against a snapshot of r360762.

| Scenario | Base → result | Verified |
|----------|---------------|----------|
| Replace "GND-Umsetzung" → "GND-Konvertierung" (2 rows) | r360762 → r365248, r365249 (2× `wbsetclaim`) | only the two `P7` values changed; GUIDs, claim order and qualifiers unchanged; search re-run shows 0 rows |
| Conflict: page on r365249, 84BA restored elsewhere (r365250), then update with the stale preview | none | dialog: "Konflikt: Q11192 changed since it was loaded (loaded r365249, now r365250)"; `lastrevid` stays r365250; the re-run shows only BE5E |
| Restore BE5E | r365250 → r365251 | content equal to r360762 |
| Cut-out " mit Beispiel" with empty replacement (1 row, dialog shows "ausschneiden (leer)") | r365251 → r365252 | only BE5E changed, to "Test GND-Umsetzung" |
| Restore via "Test GND-Umsetzung" → "Test GND-Umsetzung mit Beispiel", 84BA row deselected | r365252 → r365253 | only the selected statement was written |
| Empty result: "SUM-GND-UMSETZUNG" cut out of a value that consists only of it | none | row flagged, checkbox disabled, no Update button |

Final state r365253 has the same claim content, GUIDs and claim order as r360762.

Search performance on PROD (no entity filter, including the `wbgetentities` re-read): "GND-Umsetzung" 16 rows in 8 entities, 1.5 s; "Beispiel" 1460 rows in 755 entities, 2.9 s; "e " 5000 SPARQL hits, capped at 2000 rows and marked truncated, 2.0 s.
