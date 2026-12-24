import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Tests import the packages by name. Vitest resolves them to source so a test run never depends on
 * a previous build, and never picks up a stale dist.
 */
const resolveSource = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@vscript/lexer': resolveSource('./compiler/lexer/src/index.ts'),
      '@vscript/ast': resolveSource('./compiler/ast/src/index.ts'),
      '@vscript/parser': resolveSource('./compiler/parser/src/index.ts'),
    },
  },
  test: {
    include: ['compiler/**/tests/**/*.test.ts'],
    environment: 'node',
    reporters: ['default'],
  },
});
