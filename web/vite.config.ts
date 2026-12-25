import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const siteUrl = process.env.SITE_URL ?? (domain ? `https://${domain}` : "");

export default defineConfig({
  plugins: [
    react(),
    // Share cards need full addresses. Vercel gives the production domain at build time.
    { name: "site-url", transformIndexHtml: (html) => html.replaceAll("%SITE_URL%", siteUrl) },
  ],
  define: { global: "globalThis" },
  // Two pages: the website at / and the app at /app/.
  build: { rollupOptions: { input: ["index.html", "app/index.html"] } },
  // Production serving on Railway: `vite preview` on $PORT behind Railway's domain.
  preview: { host: "0.0.0.0", allowedHosts: true },
});
