const path = require('node:path');

module.exports = {
  apps: [
    {
      name: 'bridge',
      cwd: __dirname,
      script: 'npx',
      args: 'tsx server.ts',
      instances: 1,
      exec_mode: 'fork',
      watch: false,
      autorestart: true,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
        BRIDGE_ENV_FILE: path.join(__dirname, '.env'),
      },
    },
  ],
};
