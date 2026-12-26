import { defineConfig } from '@rslib/core';

export default defineConfig({
  lib: [
    {
      format: 'esm',
      syntax: ['node 22'],
      dts: true,
    },
    {
      format: 'cjs',
      syntax: ['node 22'],
    },
  ],
  source: {
    entry: {
      index: './src/index.ts',
      zod: './src/zod.ts'
    },
    tsconfigPath: './tsconfig.build.json'
  },
  output: {
      minify: true,
      sourceMap: true
  },
});
