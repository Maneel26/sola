// The Gmail script, as the Connect Gmail screen hands it out: the same files as
// server/gmail-script, with this user's URL and key filled in.
import code from "../../../server/gmail-script/Code.js?raw";
import manifest from "../../../server/gmail-script/appsscript.json?raw";
import { fillScript } from "./fill-script.ts";

export const INBOUND_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/inbound-email`;
export const scriptFor = (key: string) => fillScript(code, INBOUND_URL, key);
export const manifestText = manifest;
