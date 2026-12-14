import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Dev: `npm run dev` sirve en 5173 y reenvía /api al backend local (127.0.0.1:8765).
export default defineConfig({
  plugins: [react()],
  server: { host: "127.0.0.1", port: 5173, proxy: { "/api": "http://127.0.0.1:8765" } },
  build: { outDir: "dist", sourcemap: false, chunkSizeWarningLimit: 300 },
});
