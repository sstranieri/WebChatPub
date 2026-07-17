import { defineConfig } from "@playwright/test";

// Puerto dedicado (no 3000) para no chocar con otro dev server que pueda estar
// corriendo; reuseExistingServer:false fuerza levantar NUESTRA app.
const PORT = 3210;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30000,
  webServer: {
    command: `npm run dev -- -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120000,
  },
  use: { baseURL: `http://localhost:${PORT}` },
});
