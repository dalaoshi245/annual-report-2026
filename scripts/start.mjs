import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = path.join(root, 'dist-server/index.js');
const args = [];
if (process.allowedNodeEnvironmentFlags?.has('--use-system-ca')) {
  args.push('--use-system-ca');
}
args.push(entry);

const child = spawn(process.execPath, args, { stdio: 'inherit', env: process.env });
child.on('exit', (code) => process.exit(code ?? 0));
