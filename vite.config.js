import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { handleApiRequest } from "./api/cortexa-api.mjs";

function cortexaApiPlugin() {
  return {
    name: "cortexa-api-gateway",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url && req.url.startsWith("/api")) {
          const handled = await handleApiRequest(req, res);
          if (handled) return;
        }
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url && req.url.startsWith("/api")) {
          const handled = await handleApiRequest(req, res);
          if (handled) return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), cortexaApiPlugin()],
  build: {
    // fonts must stay as files: the security policy refuses fonts inlined as data: addresses
    assetsInlineLimit: (file) => (/\.(woff2?|ttf)$/i.test(file) ? false : undefined),
    rollupOptions: {
      output: {
        /* stable vendor chunks: they change rarely, so returning visitors keep them cached across releases */
        manualChunks(id) {
          if (id.includes("node_modules/react-dom") || id.includes("node_modules/react/") || id.includes("node_modules/scheduler")) return "react";
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    strictPort: true,
    allowedHosts: true,
    hmr: {
      port: 3000,
    },
  },
});
