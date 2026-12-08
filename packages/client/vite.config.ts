import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Relative asset paths, so the build runs from any folder (GitHub Pages serves it under /lanefall/).
  base: "./",
  // Bind IPv4 explicitly: on macOS "localhost" resolves to ::1 only, which some clients miss.
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
  // Three.js alone is ~700 kB; a single chunk is fine for a game shell.
  build: { chunkSizeWarningLimit: 1200 },
});
