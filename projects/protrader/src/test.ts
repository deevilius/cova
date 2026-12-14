import { withPersonas } from '@comdirect-qa/cova-comdirect';

import { personas } from './screenplay/personas';

/** Test functions of this project: the comdirect test API with the personas of Protrader. */
export const { test, it, describe } = withPersonas(personas);
