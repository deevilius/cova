import { configure } from '@testing-library/react';

// The first render of a screen in a jsdom worker can take more than the default 1 s of findBy…/waitFor on a busy CI
// runner (GitHub Actions has failed "file panel" tests that pass in 0.2 s locally). Waiting longer costs nothing
// when the element is there – a findBy… returns as soon as it appears.
configure({ asyncUtilTimeout: 5000 });
