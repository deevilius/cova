<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

type Kind = 'logo' | 'title' | 'dim' | 'command' | 'ok' | 'accent' | 'blank';

interface Line {
  kind: Kind;
  text: string;
}

// the logo of `cova` (packages/cli/src/ui/theme.ts)
const logo = [
  '    ______ ____ _    __ ___',
  '   / ____// __ \\ |  / //   |',
  '  / /    / / / / | / // /| |',
  ' / /___ / /_/ /| |/ // ___ |',
  ' \\____/ \\____/ |___//_/  |_|',
];

const script: Line[] = [
  ...logo.map((text) => ({ kind: 'logo' as const, text })),
  { kind: 'blank', text: '' },
  { kind: 'title', text: 'COMDIRECT VALIDATION ENGINE' },
  { kind: 'dim', text: 'COVA online. What shall we validate?' },
  { kind: 'blank', text: '' },
  { kind: 'command', text: 'cova doctor --env test' },
  { kind: 'accent', text: '◆ SYSTEMS CHECK' },
  { kind: 'ok', text: '  ✔ All systems nominal.' },
  { kind: 'blank', text: '' },
  { kind: 'command', text: 'cova run -p saucedemo --tag @smoke' },
  { kind: 'accent', text: '◆ MISSION REPORT · test · chromium' },
  { kind: 'ok', text: '  ✔ 12 passed   ○ 1 skipped   38.2s' },
];

const shown = ref<Line[]>(script);
const typing = ref('');
const done = ref(true);
let timer: ReturnType<typeof setTimeout> | undefined;

function wait(ms: number) {
  return new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
}

async function play() {
  shown.value = [];
  done.value = false;
  for (const line of script) {
    if (line.kind === 'command') {
      await wait(450);
      for (let index = 1; index <= line.text.length; index++) {
        typing.value = line.text.slice(0, index);
        await wait(28 + Math.random() * 40);
      }
      await wait(250);
      typing.value = '';
    } else {
      await wait(line.kind === 'logo' ? 60 : 140);
    }
    shown.value = [...shown.value, line];
  }
  done.value = true;
}

onMounted(() => {
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    void play();
  }
});

onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div class="cova-terminal" aria-label="cova in a terminal: systems check and a test run" role="img">
    <div class="cova-terminal__bar" aria-hidden="true">
      <span></span><span></span><span></span>
      <em>cova — mission control</em>
    </div>
    <pre
      class="cova-terminal__body"
      aria-hidden="true"
    ><template v-for="(line, index) in shown" :key="index"><span :class="`l-${line.kind}`"><template v-if="line.kind === 'command'"><b>$</b> </template>{{ line.text }}</span>
</template><span v-if="!done" class="l-command"><b>$</b> {{ typing }}<i class="cursor"></i></span><span v-else class="l-command"><b>$</b> <i class="cursor"></i></span></pre>
  </div>
</template>

<style scoped>
.cova-terminal {
  position: relative;
  width: 100%;
  max-width: 460px;
  border: 1px solid var(--cova-line-strong);
  border-radius: 12px;
  background: #07090d;
  box-shadow:
    0 0 0 1px rgba(0, 0, 0, 0.4),
    0 20px 60px -20px rgba(245, 196, 0, 0.35);
  overflow: hidden;
  text-align: left;
}

.cova-terminal::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: repeating-linear-gradient(to bottom, rgba(255, 255, 255, 0.025) 0 1px, transparent 1px 3px);
}

.cova-terminal__bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 14px;
  border-bottom: 1px solid rgba(245, 196, 0, 0.15);
  background: #0e1118;
}

.cova-terminal__bar span {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #2a2f3a;
}

.cova-terminal__bar span:first-child {
  background: #f5c400;
}

.cova-terminal__bar em {
  margin-left: 8px;
  font-family: var(--vp-font-family-mono);
  font-size: 11px;
  font-style: normal;
  letter-spacing: 0.06em;
  color: #6b7280;
}

.cova-terminal__body {
  margin: 0;
  padding: 16px 18px 20px;
  min-height: 352px;
  font-family: var(--vp-font-family-mono);
  font-size: 12.5px;
  line-height: 1.55;
  color: #c9d1d9;
  white-space: pre;
  overflow-x: auto;
}

.l-logo {
  color: #f5c400;
  font-weight: 700;
  text-shadow: 0 0 12px rgba(245, 196, 0, 0.45);
}

.l-title {
  color: #ffd21f;
  font-weight: 700;
  letter-spacing: 0.05em;
}

.l-dim {
  color: #8b949e;
}

.l-command b {
  color: #f5c400;
}

.l-command {
  color: #e6edf3;
}

.l-accent {
  color: #ffd21f;
}

.l-ok {
  color: #3fb950;
}

.cursor {
  display: inline-block;
  width: 7px;
  height: 1.1em;
  margin-bottom: -0.2em;
  background: #f5c400;
  animation: cova-blink 1s steps(1) infinite;
}

@keyframes cova-blink {
  50% {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cursor {
    animation: none;
  }
}
</style>
