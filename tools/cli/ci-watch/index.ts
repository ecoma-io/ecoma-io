#!/usr/bin/env node
import { runMain } from 'citty';

import app from './src/index.ts';

// citty fire-and-forget: chủ đích không chờ main promise.
void runMain(app);
