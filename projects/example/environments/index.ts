import local from './local';
import prod from './prod';
import staging from './staging';

/** All environments of this project. The first one is the default when TEST_ENV is not set. */
export const environments = [local, staging, prod];
