-- New sightings must include a photo, so researchers can verify them.
-- Checked on INSERT only: older sightings saved without a photo stay valid and
-- can still be approved, rejected or edited.
-- The app uploads the photo first and then saves the sighting with its path.

create or replace function public.require_sighting_photo()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.photo_path is null or btrim(new.photo_path) = '' then
    raise exception 'Photo is missing. Add a photo of the seagrass to submit a sighting.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists sightings_require_photo on public.sightings;
create trigger sightings_require_photo
  before insert on public.sightings
  for each row execute function public.require_sighting_photo();
