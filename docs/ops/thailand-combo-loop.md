# Thailand combo loop (Bangkok → Phuket)

Locked overnight order: **Cairo → Bangkok → Phuket → home**. Phuket-first segments are rejected.

## Prerequisites

- Bangkok single-city loop green (`docs/ops/bangkok-curated-loop.md`)
- Phuket stay inventory available for personalize (published stay or traveler-proof mock)
- Local `DATABASE_URL`

## Proof

```powershell
npx tsx scripts/ops-thailand-combo-traveler-proof.ts
```

Expect:

- Phuket-first `segments` rejected
- Personalize with bangkok then phuket returns `combo.order = [bangkok, phuket]`
- Schedule includes a domestic `BKK → HKT` transfer stop
- Preview token issued
- `combo.openJaw.wired = true` with outbound/return mock quote ids (CAI→BKK / HKT→CAI)
- Estimate line items include open-jaw intl + synthetic domestic (still labeled mock / not live)
- Open-jaw / synthetic domestic limitations present (not silent zeros)
- Flutter combo builds require **exact** check-in / check-out dates

## Notes

- Exact `checkIn` is required for combo (no flexible date-picking on the multi-segment path).
- International open-jaw is mock-only until live GDS quotes land.
- Overnight defaults for demo: Sukhumvit (Bangkok) then Patong (Phuket).
