-- Build step 4: link a sign-in account to its Sola user row.
-- users.inbound_address is the Gmail address the script reads. Signing in with Google
-- as that same address links the account. Anyone else can sign in but sees nothing:
-- row-level security only shows a user their own rows.

create or replace function public.link_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.users
     set auth_user_id = new.id
   where auth_user_id is null
     and inbound_address = lower(new.email);
  return new;
end;
$$;

create trigger link_auth_user_on_signup
  after insert on auth.users
  for each row execute function public.link_auth_user();

-- Link any sign-in accounts that already exist.
update public.users u
   set auth_user_id = a.id
  from auth.users a
 where u.auth_user_id is null and u.inbound_address = lower(a.email);
