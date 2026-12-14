import local from './local';
import test from './test';

/** All environments of this project. The first one is the default. Add more with: npx cova new stage <name> */
export const environments = [local, test];
