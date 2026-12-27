import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const PATTERNS = [
  { name: 'AWS Access Key ID', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'GitHub Token', regex: /\bgh[pousr]_[A-Za-z0-9_]{36,}\b/g },
  { name: 'Private Key Block', regex: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/g },
  { name: 'Slack Token', regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: 'Google API Key', regex: /\bAIza[0-9A-Za-z\-_]{35}\b/g },
];

const IGNORE_EXT = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.avif',
  '.ico',
  '.pdf',
  '.woff',
  '.woff2',
]);

function listCandidateFiles() {
  const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' });
  const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], {
    encoding: 'utf8',
  });
  return [...new Set([...tracked.split('\n'), ...untracked.split('\n')])].filter(Boolean);
}

const files = listCandidateFiles();
const findings = [];

for (const rel of files) {
  if (IGNORE_EXT.has(path.extname(rel).toLowerCase())) continue;
  if (rel === 'scripts/check-secrets.mjs') continue;
  let content;
  try {
    content = readFileSync(rel, 'utf8');
  } catch {
    continue;
  }
  for (const { name, regex } of PATTERNS) {
    regex.lastIndex = 0;
    if (regex.test(content)) {
      findings.push({ file: rel, pattern: name });
    }
  }
}

if (findings.length > 0) {
  console.error('Potential secrets detected:');
  for (const f of findings) {
    console.error(`  - ${f.file}: ${f.pattern}`);
  }
  process.exit(1);
}

console.log(`Secret scan passed (${files.length} files inspected, 0 findings).`);
