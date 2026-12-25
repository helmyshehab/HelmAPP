# Theanna identity review against the full-status Bali export

Read-only. The private export stays outside Git. No catalog row was written on staging.

## Result

There is no reusable Theanna catalog ID. Canggu destination `314581a8-4cf1-4c86-ba4b-c7186112d634` can be reused. Theanna needs a new draft place.

## What was checked

The staff export `GET /v1/admin/catalog/exports/bali-identity` returned 4 destinations, 120 places, and 0 identity mappings. Every lifecycle status was visible.

Theanna search terms with no hit:

- name: Theanna, Theanna Villa and Spa
- official website: `theannavilla.com`
- booking domain: `theannavillaeco.reserve-online.net`, `reserve-online.net`
- Booking.com slug: `theanna-eco-villa-and-spa`
- mapping keys: none present in the export

Canggu already holds 30 places. None of those names, websites, or slugs is Theanna.

## Address and coordinate limit

The export payload includes `addressText`, `latitude`, and `longitude` on every destination and place. The fields were not omitted by the export.

On the downloaded records:

- 0 of 120 places had an address
- 0 of 120 places had coordinates
- Canggu destination coordinates were present (`-8.64009`, destination-level only)

Address and coordinate matching could not corroborate or refute a Theanna duplicate, because the catalog records themselves had those fields empty. The duplicate check is therefore limited to name, website, booking domain, and mapping. A later catalog match can still use Theanna's sourced address `Jl. Pantai Batu Bolong No. 25A, Canggu 80361` and coordinates `-8.64673, 115.140323` once catalog rows store those fields.

## Destination reuse

Canggu destination ID `314581a8-4cf1-4c86-ba4b-c7186112d634` is published in the export. The draft place uses destination slug `canggu` and does not create or rewrite that destination.
