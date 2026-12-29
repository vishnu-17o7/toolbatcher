import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'public/', 'playwright-report/', 'test-results/'] },
  js.configs.recommended,
  // Taking a property out of an object by naming it is fine.
  { rules: { 'no-unused-vars': ['error', { ignoreRestSiblings: true }] } },
  {
    files: ['src/**/*.{js,jsx}'],
    languageOptions: { globals: globals.browser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { 'react-hooks': hooks },
    rules: hooks.configs.recommended.rules,
  },
  { files: ['jobs/**', 'tests/**', '*.config.js'], languageOptions: { globals: globals.node } },
  { files: ['tests/browser/**'], languageOptions: { globals: globals.browser } },
];
