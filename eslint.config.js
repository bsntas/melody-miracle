import globals from 'globals';

export default [
  { ignores: ['node_modules/', '.*/'] },
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.browser, gtag: 'readonly' } },
    rules: {
      'no-undef': 'error',
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
      'no-dupe-class-members': 'error',
      'no-dupe-keys': 'error',
      'no-redeclare': 'error',
      'no-unreachable': 'error',
      'no-const-assign': 'error',
      'no-self-assign': 'error',
      'use-isnan': 'error',
      'valid-typeof': 'error',
    },
  },
  { files: ['sw.js'], languageOptions: { globals: globals.serviceworker } },
  { files: ['tests/**', 'scripts/**', '*.config.js'], languageOptions: { globals: globals.node } },
];
