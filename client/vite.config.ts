import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the Vite dev server (5173) proxies API, media and websocket
// traffic to the AudQuiz server. In production the server serves client/dist itself.
const serverPort = Number(process.env.PORT ?? 3000);
const target = `http://localhost:${serverPort}`;

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // reachable from phones on the same network during development
    port: 5173,
    // changeOrigin: false keeps the browser's Host header, so the server's same-site check and the
    // GitHub sign-in return address see the address the browser is on (e.g. localhost:5173).
    proxy: {
      "/api": { target, changeOrigin: false },
      "/media": { target, changeOrigin: false },
      "/socket.io": { target, ws: true },
    },
  },
});
