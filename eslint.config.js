import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';

export default ts.config(
  { ignores: ['dist*', 'node_modules', 'test-results', 'playwright-report', '.artifacts', 'public'] },
  js.configs.recommended,
  ...ts.configs.strict,
  hooks.configs.flat.recommended,
  {
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off', // typed-array indexing in the engine
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
    },
  },
  { files: ['src/engine/**', 'src/datasets/**'], rules: { 'no-restricted-globals': ['error', 'window', 'document', 'localStorage', 'performance'] } },
  { files: ['tests/**'], rules: { 'react-hooks/rules-of-hooks': 'off', '@typescript-eslint/no-explicit-any': 'off', '@typescript-eslint/no-dynamic-delete': 'off' } },
);
