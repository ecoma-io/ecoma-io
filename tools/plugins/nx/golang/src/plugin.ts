import type { CreateNodes } from '@nx/devkit';
import { createNodes as createGraphNodes } from './graph/create-nodes';
import { createDependencies } from './graph/create-dependencies';
import type { NxGoPluginOptions } from './type';

export const createNodes: CreateNodes<NxGoPluginOptions> = createGraphNodes;

export { createDependencies };
