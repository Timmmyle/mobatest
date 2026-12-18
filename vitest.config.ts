import { defineConfig } from 'vitest/config';

// One Vitest run for the whole repo; each workspace is a project.
export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
      {
        test: {
          name: 'shared',
          root: './shared',
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'server',
          root: './server',
          include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
          environment: 'node',
          testTimeout: 15000,
        },
      },
      {
        test: {
          name: 'client',
          root: './client',
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'tests',
          root: './tests',
          include: ['unit/**/*.test.ts', 'sim/**/*.test.ts'],
          environment: 'node',
        },
      },
    ],
  },
});
