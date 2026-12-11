const SLOT = 'var SOLA = { url: "", key: "" };';

/** Put the URL and key into the script's SOLA slot. Throws if the slot is missing. */
export function fillScript(code: string, url: string, key: string): string {
  if (!code.includes(SLOT)) throw new Error("Gmail script has no SOLA slot");
  return code.replace(SLOT, `var SOLA = { url: ${JSON.stringify(url)}, key: ${JSON.stringify(key)} };`);
}
