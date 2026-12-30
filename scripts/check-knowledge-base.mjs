import fs from 'node:fs';
import path from 'node:path';

/**
 * Lightweight zero-dependency validator for docs/knowledge-base/.
 * Validates:
 * 1. Required YAML front-matter fields exist and are non-empty.
 * 2. Unique stable `id` across all documents.
 * 3. Allowed `visibility` and `status` values.
 * 4. Valid internal Markdown links.
 * 5. Absence of obvious secret/credential patterns (public-repo safety).
 */

const KB_DIR = path.resolve(process.cwd(), 'docs/knowledge-base');
const REQUIRED_FIELDS = [
  'id',
  'title',
  'summary',
  'module',
  'audience',
  'visibility',
  'requiredPermissions',
  'milestone',
  'status',
  'sources',
  'lastVerified',
  'keywords',
];
const ALLOWED_VISIBILITY = new Set(['general', 'restricted_admin_guidance']);
const ALLOWED_STATUS = new Set(['implemented', 'planned', 'unavailable', 'owner_decision_pending']);
const SECRET_PATTERNS = [
  /npg_[A-Za-z0-9]{12,}/,
  /re_[A-Za-z0-9]{16,}/,
  /GOCSPX-[A-Za-z0-9_-]{12,}/,
  /sk_live_[A-Za-z0-9]{12,}/,
  /AKIA[0-9A-Z]{16}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /postgresql:\/\/[^\s'"]+:[^\s'"]+@/,
];

function parseFrontMatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) return null;
  const [, yamlBlock, body] = match;
  const data = {};
  let currentArrayKey = null;

  for (const rawLine of yamlBlock.split(/\r?\n/)) {
    if (!rawLine.trim() || rawLine.trim().startsWith('#')) continue;
    const listMatch = rawLine.match(/^\s+-\s+(.+)$/);
    if (listMatch && currentArrayKey) {
      data[currentArrayKey].push(listMatch[1].trim().replace(/^["']|["']$/g, ''));
      continue;
    }
    const kvMatch = rawLine.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (kvMatch) {
      const key = kvMatch[1];
      const value = kvMatch[2].trim();
      if (value === '') {
        data[key] = [];
        currentArrayKey = key;
      } else {
        data[key] = value.replace(/^["']|["']$/g, '');
        currentArrayKey = null;
      }
    }
  }
  return { data, body };
}

function main() {
  if (!fs.existsSync(KB_DIR)) {
    console.error(`Knowledge base directory not found: ${KB_DIR}`);
    process.exit(1);
  }

  const files = fs
    .readdirSync(KB_DIR)
    .filter((f) => f.endsWith('.md'))
    .sort();

  if (files.length === 0) {
    console.error('No Markdown documents found in docs/knowledge-base/.');
    process.exit(1);
  }

  const errors = [];
  const seenIds = new Map();

  for (const file of files) {
    const fullPath = path.join(KB_DIR, file);
    const raw = fs.readFileSync(fullPath, 'utf8');
    const parsed = parseFrontMatter(raw);

    if (!parsed) {
      errors.push(`${file}: missing or malformed YAML front matter.`);
      continue;
    }

    const { data, body } = parsed;
    for (const field of REQUIRED_FIELDS) {
      const val = data[field];
      const empty =
        val === undefined ||
        val === null ||
        (typeof val === 'string' && val.trim().length === 0) ||
        (Array.isArray(val) && val.length === 0);
      if (empty) {
        errors.push(`${file}: missing or empty required field "${field}".`);
      }
    }

    if (typeof data.id === 'string') {
      if (seenIds.has(data.id)) {
        errors.push(
          `${file}: duplicate id "${data.id}" (already used by ${seenIds.get(data.id)}).`,
        );
      } else {
        seenIds.set(data.id, file);
      }
    }

    if (typeof data.visibility === 'string' && !ALLOWED_VISIBILITY.has(data.visibility)) {
      errors.push(`${file}: invalid visibility "${data.visibility}".`);
    }
    if (typeof data.status === 'string' && !ALLOWED_STATUS.has(data.status)) {
      errors.push(`${file}: invalid status "${data.status}".`);
    }
    if (typeof data.lastVerified === 'string' && !/^\d{4}-\d{2}-\d{2}$/.test(data.lastVerified)) {
      errors.push(`${file}: lastVerified must be YYYY-MM-DD.`);
    }

    // Verify internal Markdown links resolve inside docs/knowledge-base/.
    const linkMatches = body.matchAll(/\[[^\]]+\]\((\.\/[^)#]+)(?:#[^)]*)?\)/g);
    for (const m of linkMatches) {
      const rel = m[1];
      const target = path.resolve(KB_DIR, rel);
      if (!target.startsWith(KB_DIR) || !fs.existsSync(target)) {
        errors.push(`${file}: broken internal link "${rel}".`);
      }
    }

    // Verify referenced source paths exist in the repository.
    if (Array.isArray(data.sources)) {
      for (const src of data.sources) {
        const target = path.resolve(process.cwd(), src);
        if (!fs.existsSync(target)) {
          errors.push(`${file}: source reference does not exist "${src}".`);
        }
      }
    }

    // Reject obvious secret/credential patterns (public repo safety).
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.test(raw)) {
        errors.push(`${file}: potential credential/secret pattern detected (value omitted).`);
      }
    }
  }

  if (errors.length > 0) {
    console.error(`Knowledge base validation failed (${errors.length} error(s)):`);
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  process.stdout.write(
    `Knowledge base validation passed: ${files.length} document(s), ${seenIds.size} unique ID(s), 0 errors.\n`,
  );
}

main();
