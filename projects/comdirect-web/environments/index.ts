import { comdirectEnvironments } from '@comdirect-qa/cova-comdirect';

/** The acceptance environment test00 (the default), test19 and every devxx, featxx and testxx, e.g. `--stage test21`. */
export const environments = comdirectEnvironments({
  system: 'comdirect-web',
  roles: ['customer', 'investor'],
});
