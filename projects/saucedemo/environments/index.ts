import local from './local';
import test from './test';

/** All environments of this project. The first one is the default. Add more with: npx voight new env <name> */
export const environments = [local, test];
