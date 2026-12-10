import dev from './dev';
import int from './int';
import abn from './abn';
import prod from './prod';

/** All environments of this project. The first one is the default. */
export const environments = [dev, int, abn, prod];
