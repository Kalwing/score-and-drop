#!/usr/bin/env node
// Creates the site's one account, or changes its name and password.
// Every change ends all existing sessions, so every device is logged out.
//
// Interactive:      npm run set-password
// Non-interactive:  printf '%s\n' "$PASSWORD" | npm run set-password -- --name "Thomas"
//              or:  SD_NAME="Thomas" SD_PASSWORD="…" npm run set-password
import readline from 'node:readline';
import { openDb } from '../src/db.js';
import { getAccount, setAccount } from '../src/auth.js';

const MIN_LENGTH = 10;

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  return i > -1 ? process.argv[i + 1] : undefined;
}

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      // Echo nothing while the password is typed.
      rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(question); };
    }
    rl.question(question, (answer) => {
      if (hidden) process.stdout.write('\n');
      rl.close();
      resolve(answer);
    });
  });
}

async function readStdinLine() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8').split(/\r?\n/)[0];
}

function fail(msg) {
  console.error(`set-password: ${msg}`);
  process.exit(1);
}

const db = openDb();
const current = getAccount(db);
let name = argValue('--name') ?? process.env.SD_NAME;
let password = process.env.SD_PASSWORD;

if (process.stdin.isTTY && password === undefined) {
  console.log(current ? `Changing the account (currently "${current.name}"). Every device will be logged out.` : 'Creating the account.');
  if (name === undefined) {
    name = (await ask(current ? `Name [${current.name}]: ` : 'Name: ')).trim() || current?.name || '';
  }
  password = await ask('New password: ', { hidden: true });
  const again = await ask('Repeat it: ', { hidden: true });
  if (password !== again) fail('the two passwords differ. Nothing was changed.');
} else {
  name ??= current?.name;
  if (password === undefined) password = await readStdinLine();
}

name = (name || '').trim();
if (!name) fail('a name is required (--name "…" or SD_NAME).');
if (name.length > 100) fail('the name is longer than 100 characters.');
if (!password || password.length < MIN_LENGTH) fail(`the password must be at least ${MIN_LENGTH} characters.`);

await setAccount(db, name, password);
console.log(`${current ? 'Updated' : 'Created'} the account "${name}". All sessions have been ended.`);
