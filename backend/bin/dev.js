#!/usr/bin/env node

/**
 * Unified dev runner: starts both the Express backend API and Vite 3D frontend.
 */

import { spawn } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '../..');
const frontendDir = resolve(rootDir, 'frontend');

console.log('\n🌿 Starting Public Waste Monitoring System Dev Environment...\n');

// 1. Start backend server
const backend = spawn('node', ['--watch', 'backend/src/server.js'], {
  cwd: rootDir,
  shell: true,
  stdio: ['inherit', 'pipe', 'pipe'],
  env: { ...process.env, PORT: process.env.PORT || '5000' },
});

backend.stdout.on('data', (data) => {
  process.stdout.write(`\x1b[36m[backend]\x1b[0m ${data}`);
});

backend.stderr.on('data', (data) => {
  process.stderr.write(`\x1b[31m[backend]\x1b[0m ${data}`);
});

// 2. Start Vite frontend
const frontend = spawn('npm', ['run', 'dev'], {
  cwd: frontendDir,
  shell: true,
  stdio: ['inherit', 'pipe', 'pipe'],
  env: { ...process.env },
});

frontend.stdout.on('data', (data) => {
  process.stdout.write(`\x1b[32m[frontend]\x1b[0m ${data}`);
});

frontend.stderr.on('data', (data) => {
  process.stderr.write(`\x1b[33m[frontend]\x1b[0m ${data}`);
});

function cleanup() {
  console.log('\nShutting down dev servers...');
  try { backend.kill(); } catch (e) {}
  try { frontend.kill(); } catch (e) {}
  process.exit(0);
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
