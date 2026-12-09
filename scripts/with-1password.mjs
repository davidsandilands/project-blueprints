// Runs a command with 1Password filling in the secret references in .env, such as
// LD_API_TOKEN="op://Vault/Item/Field". The secret goes straight into the command's
// environment and is never written to a file.
//
// With more than one 1Password account, say which one holds the item by setting
// OP_ACCOUNT in .env, for example OP_ACCOUNT=my.1password.com.

import { spawn } from 'node:child_process';

try {
  // Puts the references, and OP_ACCOUNT, where the 1Password tool will find them.
  process.loadEnvFile();
} catch {
  // No .env file, so there is nothing for 1Password to fill in.
}

const command = process.argv.slice(2);
if (command.length === 0) {
  console.error('Give the command to run, for example: node scripts/with-1password.mjs npm run dev');
  process.exit(1);
}

const child = spawn('op', ['run', '--', ...command], { stdio: 'inherit' });

child.on('error', (error) => {
  console.error(error.code === 'ENOENT' ? 'The 1Password command-line tool, "op", is not installed.' : error.message);
  process.exit(1);
});
child.on('exit', (code) => process.exit(code ?? 1));

// Pass a request to stop on to the command, so it shuts down with this script.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal));
}
