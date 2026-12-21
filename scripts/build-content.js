import { build } from 'esbuild';

// The content script is no longer declared in manifest.json (so the extension
// asks for no site access at install time). It is bundled here to fixed names
// and injected on demand / registered dynamically by the background script.
await build({
    entryPoints: { content: 'src/content_scripts/index.ts' },
    bundle: true,
    format: 'iife',
    target: 'chrome110',
    outdir: 'dist',
    charset: 'utf8',
    legalComments: 'none',
    logLevel: 'warning',
});
