-- Staff-recorded drive duration for the vehicle and route in the observation.
alter table planner.airport_transfer_observations
  add column if not exists drive_minutes smallint
    check (drive_minutes between 1 and 360);
