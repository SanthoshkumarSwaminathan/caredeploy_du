module.exports = {
  apps: [
    {
      name: "CareDeploy",
      cwd: __dirname,
      script: "npm",
      args: "start",
      exec_mode: "fork",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "500M",
      time: true,
      env: {
        NODE_ENV: "production",
        PORT: "9004",
        ENABLE_DB_SYNC: "false",
        AUTO_SEED_ON_STARTUP: "false",
      },
    },
  ],
};
