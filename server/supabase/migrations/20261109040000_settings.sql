-- Build step 8: Settings. The app may change only the two notification switches on
-- the user's own row; everything else on users stays server-side.
revoke update on users from authenticated, anon;
grant update (notify_on_way, notify_landed) on users to authenticated;
create policy "own notification switches" on users
  for update to authenticated
  using (auth_user_id = auth.uid())
  with check (auth_user_id = auth.uid());
