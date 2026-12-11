// Shared by functions the app calls with the signed-in user's token (Deno only).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export const authUserFor = (db: SupabaseClient) => async (token: string) => {
  const { data, error } = await db.auth.getUser(token);
  return error || !data.user ? null : data.user.id;
};

export const solaUserFor = (db: SupabaseClient) => async (authId: string) => {
  const { data, error } = await db.from("users").select("id").eq("auth_user_id", authId).maybeSingle();
  if (error) throw new Error(`users: ${error.message}`);
  return data?.id ?? null;
};
