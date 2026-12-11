// Deploy: supabase functions deploy delete-my-data --no-verify-jwt --use-api (checks the token itself)
import { createClient } from "npm:@supabase/supabase-js@2";
import { handleDelete } from "./handler.ts";
import { authUserFor, solaUserFor } from "../_shared/user-auth.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

Deno.serve((req) =>
  handleDelete(req, {
    authUser: authUserFor(db),
    userForAuth: solaUserFor(db),
    async deleteUserRow(userId) {
      const { error } = await db.from("users").delete().eq("id", userId);
      if (error) throw new Error(`users delete: ${error.message}`);
    },
    async deleteAuthUser(authId) {
      const { error } = await db.auth.admin.deleteUser(authId);
      if (error) throw new Error(`auth delete: ${error.message}`);
    },
  })
);
