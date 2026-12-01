import { readdir, unlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';

export const workerSources = {
  '/simWorker.js': './src/engine/simWorker.ts',
  '/frequencyResponseWorker.js': './src/engine/frequencyResponseWorker.ts',
} as const;

if (import.meta.main) {
  const outdir = join(import.meta.dir, 'dist');
  const build = await Bun.build({
    entrypoints: ['./index.html', ...Object.values(workerSources)],
    outdir,
    target: 'browser',
    splitting: true,
    minify: true,
    reactCompiler: true,
    define: { 'process.env.NODE_ENV': '"production"' },
    naming: { entry: '[name].[ext]', chunk: 'assets/[name]-[hash].[ext]', asset: 'assets/[name]-[hash].[ext]' },
  });
  if (!build.success) {
    for (const error of build.logs) console.error(error);
    process.exit(1);
  }

  for (const family of ['inter', 'jetbrains-mono']) {
    await Bun.write(join(outdir, 'licenses', family + '.txt'),
      Bun.file(new URL(import.meta.resolve(`@fontsource-variable/${family}/LICENSE`))));
  }

  // Retain only the current hashed bundles before embedding dist in the executable.
  const outputs = new Set(build.outputs.map(output => resolve(output.path)));
  const expected = ['index.html', 'simWorker.js', 'frequencyResponseWorker.js'];
  if (!build.outputs.some(output => output.path.includes('assets') && output.path.endsWith('.js'))) {
    throw new Error('Missing hashed JS bundle');
  }
  for (const path of outputs) {
    if (!(await Bun.file(path).exists())) throw new Error('Missing built asset ' + path);
  }
  for (const name of expected) {
    const path = join(outdir, name);
    if (!outputs.has(path) || !(await Bun.file(path).exists())) throw new Error('Missing output ' + name);
  }
  for (const family of ['inter', 'jetbrains-mono']) outputs.add(join(outdir, 'licenses', family + '.txt'));
  for (const entry of await readdir(outdir, {recursive: true, withFileTypes: true})) {
    const path = join(entry.parentPath, entry.name);
    if (entry.isFile() && !outputs.has(resolve(path))) await unlink(path);
  }
}
