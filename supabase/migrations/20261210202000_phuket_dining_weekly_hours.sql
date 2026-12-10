-- Weekly hours where a single daily window misrepresented sources (editorial; Michelin/official).
with targets as (
  select *
  from (values
    (
      'phuket-003',
      '{"daily":{"start":"17:00","end":"23:59"},"weekly":{"mon":{"closed":true},"tue":{"windows":[{"start":"17:00","end":"23:59"}]},"wed":{"windows":[{"start":"17:00","end":"23:59"}]},"thu":{"windows":[{"start":"17:00","end":"23:59"}]},"fri":{"windows":[{"start":"17:00","end":"23:59"}]},"sat":{"windows":[{"start":"17:00","end":"23:59"}]},"sun":{"windows":[{"start":"17:00","end":"23:59"}]}}}'::jsonb,
      'Michelin listing; Monday closure modeled. Late-night close stored as 23:59 (same-day planner limit).'
    ),
    (
      'phuket-012',
      '{"daily":{"start":"11:30","end":"22:30"},"weekly":{"mon":{"windows":[{"start":"11:30","end":"16:00"},{"start":"18:00","end":"22:30"}]},"tue":{"windows":[{"start":"11:30","end":"16:00"},{"start":"18:00","end":"22:30"}]},"wed":{"windows":[{"start":"11:30","end":"16:00"},{"start":"18:00","end":"22:30"}]},"thu":{"windows":[{"start":"11:30","end":"16:00"},{"start":"18:00","end":"22:30"}]},"fri":{"windows":[{"start":"11:30","end":"16:00"},{"start":"18:00","end":"22:30"}]},"sat":{"windows":[{"start":"11:30","end":"16:00"},{"start":"18:00","end":"22:30"}]},"sun":{"windows":[{"start":"11:30","end":"16:00"},{"start":"18:00","end":"22:30"}]}}}'::jsonb,
      'Hotel restaurant: lunch and dinner windows from official Mom Tri / Boathouse scheduling pages; not rechecked on migrate.'
    )
  ) as t(external_key, opening_hours, note)
)
update catalog.place_dining_details d
set opening_hours = targets.opening_hours
from catalog.places p
join targets on targets.external_key = p.external_key
where d.place_id = p.id
  and p.lifecycle_status = 'published';