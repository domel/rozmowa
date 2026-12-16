import tseslint from 'typescript-eslint'
export default [{ ignores: ['dist/**', 'playwright-report/**'] }, ...tseslint.configs.recommended]
