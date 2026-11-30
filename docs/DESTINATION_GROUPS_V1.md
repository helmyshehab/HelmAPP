# Destination groups + upfront route intent (v1)

Client-side Explore grouping and Build route choice. **No catalog import/publish and no shared catalog mutations** in this slice.

## Grouping model

Leaf destinations remain the catalog truth (`ubud`, `uluwatu`, `canggu`, `seminyak`, `istanbul`, …). Traveler groups are a Flutter registry in `destination_group.dart`:

| Group id | Label | Kind | Members (intended) | Plannable Build entry today |
|----------|-------|------|--------------------|-----------------------------|
| `turkiye` | Türkiye | country | istanbul, trabzon, cappadocia | none via Explore→Build (Istanbul packages/demo only) |
| `bali` | Bali, Indonesia | region | ubud, uluwatu, canggu, seminyak | **all four** (Build entry); overnight bases Ubud + Uluwatu when lodging is published |

Only **published** members appear. Empty groups are omitted. Ungrouped published destinations still list under “More destinations.” Direct search still matches individual destination names (and group labels).

DB already has `catalog.destinations.parent_id` for staff hierarchy; public Explore DTOs do not expose it yet. A later slice can wire `parentId` / `topLevelOnly` without changing leaf place `destination_slug` scoping.

## What each group supports today

### Bali, Indonesia

- Browse: Ubud (and companions when published).
- Build my trip: from any Bali area overview → route intent → questionnaire → Trip Preview (rules-based route; no Suggested Route interstitial).
- Create my journey: after choosing Bali/Ubud, the same area picker appears before dates.
- Overnight bases (max 2): Ubud + Uluwatu when Uluwatu lodging is published. Canggu / Seminyak stay-one requests explain the overnight limitation instead of silently substituting Ubud.
- Day visits: Canggu / Seminyak (and Uluwatu when not overnight) when places are published.
- Checkout: single-stop Ubud only; split-stay and non-Ubud overnight checkout remain unavailable with clear copy.

### Türkiye

- Browse: Istanbul when published. Trabzon / Cappadocia appear when published catalog rows exist (none in seed/staging today).
- Preserve existing Istanbul package / demo planning. Do not treat Trabzon/Cappadocia as plannable until catalog + planner support land.

## Staging fixture / coverage gap

Per `BALI_CATALOG_READINESS.md` (audit snapshot): staging has published Ubud with thin places; Canggu / Uluwatu / Seminyak destinations may be missing until approved import + lifecycle publish. Multi-area Suggested Route and day visits gate on **published** places only. Tests use explicit published-slug fixtures; they do not mutate shared staging data.

## Expanding beyond Bali

1. Publish companion destinations + lodging/day-visit places.
2. Optionally set `parent_id` to a Bali parent and expose parent fields on the public API.
3. Add Türkiye areas to the planner allowlist only when itinerary/pricing support exists.
4. Coordinate overlapping Build questionnaire edits with Jana before large step reorderings.
