import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'supabase', 'fixtures', '.claude'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // All time reads go through src/clock (virtual clock + server skew).
      'no-restricted-properties': [
        'error',
        { object: 'Date', property: 'now', message: 'Use now()/realNow() from src/clock.' },
        { object: 'performance', property: 'timeOrigin', message: 'Use src/clock.' },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'new Date() with no args reads the wall clock. Use src/clock.',
        },
      ],
    },
  },
  {
    files: ['src/clock/**', 'scripts/**'],
    rules: { 'no-restricted-properties': 'off', 'no-restricted-syntax': 'off' },
  },
);
