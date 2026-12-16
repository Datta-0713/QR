import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';

const sharedRules = {
  'no-unused-vars': [
    'error',
    { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true },
  ],
  'no-empty': ['error', { allowEmptyCatch: true }],
  'no-console': 'off',
  eqeqeq: ['error', 'smart'],
  'no-var': 'error',
  'prefer-const': ['error', { destructuring: 'all' }],
};

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/.expo/**',
      '**/.vite/**',
      'apps/mobile/.expo/**',
      '.pgdev/**',
      'apps/generated/**',
      '**/*.min.js',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,jsx,mjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: sharedRules,
  },

  /* API, scripts, root config: Node */
  {
    files: ['apps/api/**/*.js', 'scripts/**/*.{js,mjs}', 'api/**/*.js', '*.config.js'],
    languageOptions: { globals: { ...globals.node } },
  },

  /* Web app: browser + React */
  {
    files: ['apps/web/src/**/*.{js,jsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.es2024 } },
    plugins: { react, 'react-hooks': reactHooks },
    settings: { react: { version: '19.3' } },
    rules: {
      ...react.configs.flat.recommended.rules,
      ...react.configs.flat['jsx-runtime'].rules,
      ...reactHooks.configs.recommended.rules,
      // Standard reset-on-open dialog forms and derived-state effects are intentional in this UI.
      // rules-of-hooks, exhaustive-deps and refs stay on; the compiler-only heuristic is off.
      'react-hooks/set-state-in-effect': 'off',
      'react/prop-types': 'off',
      'react/no-unescaped-entities': 'off',
    },
  },

  /* Mobile app (Expo / React Native): JSX + React + Node-style globals */
  {
    files: ['apps/mobile/App.js', 'apps/mobile/src/**/*.js'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser, __DEV__: 'readonly' },
    },
    plugins: { react, 'react-hooks': reactHooks },
    settings: { react: { version: '19.3' } },
    rules: {
      ...react.configs.flat.recommended.rules,
      ...react.configs.flat['jsx-runtime'].rules,
      ...reactHooks.configs.recommended.rules,
      'react-hooks/set-state-in-effect': 'off',
      'react/prop-types': 'off',
      'react/no-unescaped-entities': 'off',
    },
  },
];
