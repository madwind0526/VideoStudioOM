import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Ports are allocated in E:\Claude\PORTS.md (frontend 5184, backend 4314).
export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5184,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:4314" },
    // Vite must not watch the project folders: on Windows a watched folder cannot be moved to the trash (EPERM), and their files are not source.
    watch: { ignored: ["**/projects/**", "**/data/**", "**/dist/**"] },
  },
});
