import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const apiTarget = process.env.VITE_API_TARGET ?? "http://localhost:8080";
const wsTarget = apiTarget.replace(/^http/, "ws");
const webPort = Number(process.env.VITE_WEB_PORT ?? 5173);

export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: webPort,
    strictPort: true,
    allowedHosts: true,
    proxy: {
      "/api": apiTarget,
      "/healthz": apiTarget,
      "/ws": {
        target: wsTarget,
        ws: true,
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setup.ts",
  },
});
