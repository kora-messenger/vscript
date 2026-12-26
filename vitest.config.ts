import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

/**
 * Tests import the packages by name. Vitest resolves every package to its source, so a test run
 * never depends on a previous build and never picks up a stale dist.
 */
const resolveSource = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@vscript/lexer': resolveSource('./compiler/lexer/src/index.ts'),
      '@vscript/ast': resolveSource('./compiler/ast/src/index.ts'),
      '@vscript/parser': resolveSource('./compiler/parser/src/index.ts'),
      '@vscript/symbols': resolveSource('./compiler/symbols/src/index.ts'),
      '@vscript/modules': resolveSource('./compiler/modules/src/index.ts'),
      '@vscript/resolver': resolveSource('./compiler/resolver/src/index.ts'),
      '@vscript/checker': resolveSource('./compiler/checker/src/index.ts'),
      '@vscript/ir': resolveSource('./compiler/ir/src/index.ts'),
      '@vscript/bytecode': resolveSource('./compiler/bytecode/src/index.ts'),
      '@vscript/vm': resolveSource('./compiler/vm/src/index.ts'),
      '@vscript/cli': resolveSource('./compiler/cli/src/index.ts'),
    },
  },
  test: {
    include: ['compiler/**/tests/**/*.test.ts'],
    environment: 'node',
    reporters: ['default'],
  },
});
