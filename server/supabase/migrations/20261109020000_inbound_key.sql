-- Build step 5: each user's own key for the Gmail script. The app fills it into the
-- script it hands out, so nobody needs the server-wide INBOUND_SECRET. The user can
-- read their own key through row-level security; nobody else can.
alter table users
  add column inbound_key text not null unique
    default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
