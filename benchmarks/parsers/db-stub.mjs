// Lets benchmarks import modules that read SQLite without Electron: db/schema.js is
// replaced by an in-memory node:sqlite database the benchmark fills itself.
import { registerHooks } from 'module';
import { DatabaseSync } from 'node:sqlite';
globalThis.__benchDb = new DatabaseSync(':memory:');
const SRC = `export const getDb = () => globalThis.__benchDb;`;
registerHooks({
  resolve(spec, ctx, next) { return /(?:^|\/)schema\.js$/.test(spec) ? { url: 'stub:schema', shortCircuit: true } : next(spec, ctx); },
  load(url, ctx, next) { return url === 'stub:schema' ? { format: 'module', source: SRC, shortCircuit: true } : next(url, ctx); },
});
export const db = globalThis.__benchDb;
