import { createApp } from "./api/app.js";
import { PORT, DATA_DIR } from "./config.js";
import fs from "node:fs/promises";

async function main() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`AI Video Editor server listening on http://localhost:${PORT}`);
    console.log(`Projects stored under ${DATA_DIR}`);
  });
}

main().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
