import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // The Connect Gmail screen bundles the script from ../server/gmail-script.
  server: { port: 5173, fs: { allow: [".."] } },
});
