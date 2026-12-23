import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // Garden serves at /seed/<slug>/; relative asset paths keep the build
  // portable across that subpath and Cloudflare's root deploy.
  base: "./",
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom"],
          jszip: ["jszip"],
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    proxy: {
      "/oa/": {
        target: "http://127.0.0.1:5198",
        changeOrigin: true,
        bypass(req) {
          const local = ["::1","127.0.0.1","::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
          if (!local || !["localhost:5173","127.0.0.1:5173"].includes(req.headers.host)) return false;
          if (req.method !== "GET" && req.headers.origin !== "http://" + req.headers.host) return false;
        },
        configure(proxy) {
          proxy.on("proxyReq", request => request.setHeader("Origin", "http://127.0.0.1:5198"));
        }
      }
    }
  }
});
