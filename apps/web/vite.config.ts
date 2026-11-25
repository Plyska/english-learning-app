import { fileURLToPath, URL } from "node:url";
import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const workspace = fileURLToPath(new URL("../../", import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, workspace, ["WEB_PORT", "API_PORT"]);
  return {
    plugins: [react(), tailwind()],
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    server: {
      host: "127.0.0.1",
      port: Number(env.WEB_PORT ?? 5181),
      strictPort: true,
      proxy: { "/api": `http://127.0.0.1:${env.API_PORT ?? 3011}` },
    },
  };
});
