const { execSync } = require("child_process");

if (process.env.ALLOW_DB_PUSH !== "true") {
  console.error(
    [
      "Refusing to run 'drizzle-kit push' automatically.",
      "This repository is connected to a shared unified PostgreSQL database.",
      "If you really intend to apply schema changes manually, re-run with ALLOW_DB_PUSH=true.",
    ].join(" "),
  );
  process.exit(1);
}

execSync("npx drizzle-kit push", {
  stdio: "inherit",
  env: process.env,
});
