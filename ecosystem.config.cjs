const fs = require('node:fs');
const path = require('node:path');

const [nodeMajor, nodeMinor] = process.versions.node.split('.').map((n) => Number(n) || 0);
const supportsImportFlag = nodeMajor > 20 || (nodeMajor === 20 && nodeMinor >= 6) || (nodeMajor === 18 && nodeMinor >= 19);
const localTsxBin = path.join(__dirname, 'node_modules', '.bin', 'tsx');
const hasLocalTsxPkg = fs.existsSync(path.join(__dirname, 'node_modules', 'tsx'));

// Run Node directly with `--import tsx` (single PID, no `npx` wrapper that can leave
// orphaned grandchild processes holding port 3000 across `pm2 restart` / `pm2 delete`).
const appConfig =
  supportsImportFlag && hasLocalTsxPkg
    ? {
        script: path.join(__dirname, 'server.ts'),
        interpreter: 'node',
        interpreter_args: '--import tsx',
      }
    : fs.existsSync(localTsxBin)
      ? {
          script: localTsxBin,
          args: path.join(__dirname, 'server.ts'),
          interpreter: 'none',
        }
      : {
          script: 'npx',
          args: 'tsx server.ts',
        };

module.exports = {
  apps: [
    {
      name: 'bridge',
      cwd: __dirname,
      ...appConfig,
      instances: 1,
      exec_mode: 'fork',
      watch: false,
      autorestart: true,
      kill_timeout: 5000,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
        BRIDGE_ENV_FILE: path.join(__dirname, '.env'),
      },
    },
  ],
};
