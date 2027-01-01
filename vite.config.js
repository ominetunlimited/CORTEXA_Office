import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
