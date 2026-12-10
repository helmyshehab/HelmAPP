# Thailand AI staging gate

Turn `PLANNER_AI_KILL_SWITCH` off in **staging only** after these gates stay green.

## Preconditions

1. Persona smoke green (`ops-thailand-persona-smoke.ts`) with kill switch **on**.
2. Live hotel mapping skeleton filled for published Sukhumvit + Patong (`ops-thailand-hotel-live-mappings.ts`).
3. Allowlist golden tests green: `test/thailand-ai-allowlist.test.ts`.
4. AI may select **only** request-scoped aliases from published shortlists (`buildPlannerAliases` / `resolvePlanningSelection`). Hallucinated aliases fail closed → deterministic fallback.

## Staging enable

```bash
PLANNER_PERSONALIZATION_ENABLED=true
PLANNER_AI_KILL_SWITCH=false
AI_PROVIDER=openai   # or configured staging provider — never invent venues
HOTEL_LIVE_QUOTES_ENABLED=true   # preferred before AI so shortlist prices are honest
```

## Fail-closed rules (do not relax for 20-country scale)

- Shortlist is the universe: stay/experience aliases only.
- Invalid alias → limitation `invalid_alias` → fallback, not invented IDs.
- Unpublished / quality_hold inventory never enters the shortlist.
- Kill switch remains the production default until a second country has the same harness.

## Verify

```powershell
cd services/helm-backend
node --import tsx --test test/thailand-ai-allowlist.test.ts
npx tsx scripts/ops-thailand-persona-smoke.ts
# Then one staging personalize with kill switch off; assert selected IDs ⊆ published catalog
```
