import { checkDatabaseReadiness, resetDbHandleForTests } from './client';

async function main() {
  try {
    const status = await checkDatabaseReadiness();
    process.stdout.write(`${JSON.stringify({ database: status })}\n`);
    if (status === 'down') {
      process.exitCode = 1;
    }
  } finally {
    await resetDbHandleForTests();
  }
}

void main();
