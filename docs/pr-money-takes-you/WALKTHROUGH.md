# Where does your money take you? — demo walkthrough

## Catalog / pricing audit (v1)

| Destination / route | Planner | Complete demo price | Server quote / checkout |
|---------------------|---------|---------------------|-------------------------|
| Ubud single stay | Yes | Yes | Yes |
| Ubud → Uluwatu split | Yes (nights ≥ 4) | Yes when Uluwatu lodge rated | Yes |
| Canggu / Seminyak alone | Day visits only | No overnight quote | No |
| Istanbul | Packages only | No server rates | No |

Staging currently publishes Ubud, Uluwatu, Canggu, Seminyak, and Istanbul, but **Money Takes You v1** only emits **verified priced** options for Ubud and Ubud→Uluwatu. Istanbul remains a catalog/package gap for complete priced comparison.

## Demo inputs that yield two options

- **Budget:** `100000` EGP **for the whole group** (or `50000` per person × 2 adults)
- **Party:** 2 adults
- **Nights:** 6 (nights-only)
- **Interests:** culture (+ food optional)
- **Pace:** balanced
- **Coverage:** flights, stays, activities
- **Departure:** Cairo (required when flights are covered)
- **Budget flexibility:** a little flexible (target)

**Expected options**

1. **Ubud stay** — single overnight base, verified within budget  
2. **Ubud → Uluwatu** — split stay with day-4 move, verified within budget (higher lodging)

## Customize edit that changes EGP

1. Choose **Customize this trip** on either option.  
2. In Trip Preview, switch stay tier (base ↔ upgrade) or toggle a priced activity.  
3. Local estimate / EGP total updates without restarting Money Takes You.  
4. Changing a priced selection invalidates any stale server quote; checkout still requires a fresh valid quote.

## Still unverified in this PR

- Full phone-width visual QA / RTL screenshot pass beyond analyzer + widget tests  
- Live staging API end-to-end from a physical device (planner unit tests + Admin staging catalog SQL audit cover data support)
