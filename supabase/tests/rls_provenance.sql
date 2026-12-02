-- Helm حلم — PR1 provenance RLS / ancestry / content-write gate harness
-- Assumes: current_user = helm_authenticated, inside a transaction.
\set ON_ERROR_STOP on

do $$
declare
  n int;
  root_id uuid := gen_random_uuid();
  mid_id uuid := gen_random_uuid();
  leaf_id uuid := gen_random_uuid();
  place_id uuid := gen_random_uuid();
  pub_root uuid := gen_random_uuid();
  pub_mid uuid := gen_random_uuid();
  pub_leaf uuid := gen_random_uuid();
  pub_place uuid := gen_random_uuid();
  target uuid;
  s catalog.lifecycle_status;
begin
  -- Elevated setup (leave JWT role for service-style writes)
  reset role;

  -- Fail-closed gate: empty/absent setting must evaluate to false.
  perform set_config('catalog.content_write_helper', '', true);
  if catalog.content_write_helper_active() then
    raise exception 'empty content_write_helper setting must fail closed';
  end if;

  -- Ungated content write must fail even for elevated role.
  begin
    update catalog.places
      set name_en = name_en || ' ungated'
      where id = 'a1111111-1111-1111-1111-111111111111';
    raise exception 'ungated place content write was allowed';
  exception
    when check_violation then null;
    when others then
      if sqlerrm like '%content write helper%' then null; else raise; end if;
  end;

  -- Valid gated write path (Nest helper simulation)
  perform set_config('catalog.content_write_helper', '1', true);
  update catalog.places
    set name_en = name_en
    where id = 'a1111111-1111-1111-1111-111111111111';

  -- Ancestry fixtures: archived grandparent chain + fully published chain
  insert into catalog.destinations (
    id, slug, name_en, name_ar, country_code, lifecycle_status, parent_id
  ) values
    (root_id, 'prov-arch-root-' || replace(root_id::text, '-', ''), 'Arch Root', 'جذر', 'TR', 'archived', null),
    (mid_id, 'prov-arch-mid-' || replace(mid_id::text, '-', ''), 'Arch Mid', 'وسط', 'TR', 'draft', root_id),
    (leaf_id, 'prov-arch-leaf-' || replace(leaf_id::text, '-', ''), 'Arch Leaf', 'ورقة', 'TR', 'draft', mid_id),
    (pub_root, 'prov-pub-root-' || replace(pub_root::text, '-', ''), 'Pub Root', 'جذر', 'TR', 'draft', null),
    (pub_mid, 'prov-pub-mid-' || replace(pub_mid::text, '-', ''), 'Pub Mid', 'وسط', 'TR', 'draft', pub_root),
    (pub_leaf, 'prov-pub-leaf-' || replace(pub_leaf::text, '-', ''), 'Pub Leaf', 'ورقة', 'TR', 'draft', pub_mid);

  foreach target in array array[mid_id, leaf_id, pub_root, pub_mid, pub_leaf]
  loop
    select lifecycle_status into s from catalog.destinations where id = target;
    if s = 'draft' then
      update catalog.destinations set lifecycle_status = 'pending_verification' where id = target;
      s := 'pending_verification';
    end if;
    if s = 'pending_verification' then
      update catalog.destinations set lifecycle_status = 'verified' where id = target;
      s := 'verified';
    end if;
    if s = 'verified' then
      update catalog.destinations set lifecycle_status = 'approved' where id = target;
      s := 'approved';
    end if;
    if s = 'approved' then
      update catalog.destinations set lifecycle_status = 'published', published_at = now() where id = target;
    end if;
  end loop;

  insert into catalog.places (
    id, destination_id, category, slug, name_en, name_ar, lifecycle_status
  ) values
    (place_id, leaf_id, 'attraction', 'prov-arch-place-' || replace(place_id::text, '-', ''), 'Hidden Place', 'مخفي', 'draft'),
    (pub_place, pub_leaf, 'attraction', 'prov-pub-place-' || replace(pub_place::text, '-', ''), 'Visible Place', 'ظاهر', 'draft');

  foreach target in array array[place_id, pub_place]
  loop
    update catalog.places set lifecycle_status = 'pending_verification' where id = target;
    update catalog.places set lifecycle_status = 'verified' where id = target;
    update catalog.places set lifecycle_status = 'approved' where id = target;
    update catalog.places set lifecycle_status = 'published', published_at = now() where id = target;
  end loop;

  perform set_config('catalog.content_write_helper', '', true);

  if catalog.destination_ancestry_is_public(leaf_id) then
    raise exception 'archived grandparent chain must not be public';
  end if;
  if not catalog.destination_ancestry_is_public(pub_leaf) then
    raise exception 'fully published chain must be public';
  end if;

  -- Real SELECTs under intended database roles
  set local role helm_authenticated;
  perform set_config('request.jwt.claim.sub', '55555555-5555-5555-5555-555555555555', true);

  select count(*) into n from catalog.destinations where id = leaf_id;
  if n <> 0 then
    raise exception 'customer saw destination with archived grandparent';
  end if;
  select count(*) into n from catalog.places where id = place_id;
  if n <> 0 then
    raise exception 'customer saw place under archived grandparent';
  end if;
  select count(*) into n from catalog.destinations where id = pub_leaf;
  if n <> 1 then
    raise exception 'customer should see fully published destination chain leaf, got %', n;
  end if;
  select count(*) into n from catalog.places where id = pub_place;
  if n <> 1 then
    raise exception 'customer should see place under published ancestry, got %', n;
  end if;

  -- Staff still see non-public ancestry via staff SELECT policy
  perform set_config('request.jwt.claim.sub', '66666666-6666-6666-6666-666666666666', true);
  select count(*) into n from catalog.destinations where id = leaf_id;
  if n <> 1 then
    raise exception 'operator should see archived-grandparent destination for ops, got %', n;
  end if;

  raise notice 'RLS_PROVENANCE_OK';
end $$;
