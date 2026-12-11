import type { Theme } from 'vitepress';
import DefaultTheme from 'vitepress/theme';
import { h } from 'vue';

import CovaStatus from './components/CovaStatus.vue';
import CovaTerminal from './components/CovaTerminal.vue';
import './style.css';

/** The default VitePress theme in COVA colours: the CLI's terminal on the home page, a status readout below it. */
export default {
  extends: DefaultTheme,
  Layout: () =>
    h(DefaultTheme.Layout, null, {
      'home-hero-image': () => h(CovaTerminal),
      'home-features-before': () => h(CovaStatus),
    }),
  enhanceApp({ app }) {
    app.component('CovaTerminal', CovaTerminal);
  },
} satisfies Theme;
