import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, existsSync, statSync} from 'node:fs';
import {join, dirname, resolve} from 'node:path';

/**
 * Every name an edge function imports must actually be exported.
 *
 * Deno is not installed here and `supabase functions deploy` does not
 * typecheck, so a missing export is only discovered when the deployed function
 * refuses to boot — which is what happened: moving formatHumanDate into a new
 * module left the api function importing a name that no longer existed, and
 * the first sign of it was BOOT_ERROR on a live endpoint.
 *
 * This resolves the local import graph of every function and checks the names,
 * which is the specific failure that cannot be caught any other way in this
 * repo.
 */
const FUNCTIONS_DIR = new URL('../supabase/functions', import.meta.url).pathname;

/** `import {a, b as c, type D} from './x.ts'` → specifier plus local names. */
function localImports(source: string): Array<{specifier: string; names: string[]}> {
  const out: Array<{specifier: string; names: string[]}> = [];
  const pattern = /import\s+(type\s+)?\{([^}]*)\}\s*from\s*['"](\.[^'"]+)['"]/g;

  for (const match of source.matchAll(pattern)) {
    const names = match[2]
      .split(',')
      .map(part => part.trim().replace(/^type\s+/, ''))
      // `a as b` imports a and binds b; it is `a` that must be exported.
      .map(part => (part.includes(' as ') ? part.split(' as ')[0].trim() : part))
      .filter(Boolean);
    if (names.length > 0) out.push({specifier: match[3], names});
  }
  return out;
}

function exportedNames(source: string): Set<string> {
  const names = new Set<string>();

  for (const match of source.matchAll(
    /export\s+(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g,
  )) {
    names.add(match[1]);
  }
  // Re-export lists: `export {a, b};` and `export type {C};`
  for (const match of source.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}/g)) {
    for (const part of match[1].split(',')) {
      const alias = part.includes(' as ') ? part.split(' as ')[1] : part;
      const clean = alias.trim().replace(/^type\s+/, '');
      if (clean) names.add(clean);
    }
  }
  return names;
}

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...tsFiles(full));
    else if (entry.endsWith('.ts')) out.push(full);
  }
  return out;
}

test('every local import in an edge function resolves to a real export', () => {
  const problems: string[] = [];

  for (const file of tsFiles(FUNCTIONS_DIR)) {
    const source = readFileSync(file, 'utf8');

    for (const {specifier, names} of localImports(source)) {
      const target = resolve(dirname(file), specifier);
      if (!existsSync(target)) {
        problems.push(`${file.replace(FUNCTIONS_DIR, '')}: imports ${specifier}, which does not exist`);
        continue;
      }
      const exported = exportedNames(readFileSync(target, 'utf8'));
      for (const name of names) {
        if (!exported.has(name)) {
          problems.push(
            `${file.replace(FUNCTIONS_DIR, '')}: imports { ${name} } from ${specifier}, which does not export it`,
          );
        }
      }
    }
  }

  assert.deepEqual(
    problems,
    [],
    `A missing export only shows up as BOOT_ERROR on the deployed function:\n${problems.join('\n')}`,
  );
});

test('local imports carry a file extension, as Deno requires', () => {
  // Extensionless works under tsx and fails at runtime in Deno, so a function
  // importing a shared module without one boots to an error. Deno wants an
  // extension, not specifically .ts — stripe-webhook legitimately imports a
  // .js file.
  const allowed = ['.ts', '.js', '.mjs', '.json'];
  const problems: string[] = [];

  for (const file of tsFiles(FUNCTIONS_DIR)) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/from\s*['"](\.[^'"]+)['"]/g)) {
      const specifier = match[1];
      if (!allowed.some(ext => specifier.endsWith(ext))) {
        problems.push(
          `${file.replace(FUNCTIONS_DIR, '')}: ${specifier} needs a file extension for Deno`,
        );
      }
    }
  }

  assert.deepEqual(problems, [], problems.join('\n'));
});
