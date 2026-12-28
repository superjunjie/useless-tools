import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const devHost = env.TAURI_DEV_HOST;

  return {
    plugins: [react()],
    clearScreen: false,
    server: {
      port: 1420,
      strictPort: true,
      host: devHost || "127.0.0.1",
      hmr: devHost
        ? {
            protocol: "ws",
            host: devHost,
            port: 1421,
          }
        : undefined,
      watch: {
        ignored: ["**/src-tauri/**"],
      },
    },
    build: {
      target: ["es2021", "chrome100", "safari15"],
    },
  };
});
