<script setup lang="ts">
declare const __COVA_STATUS__: { version: string; projects: number; stages: number };

const status = __COVA_STATUS__;
const readout: Array<[string, string]> = [
  ['projects', String(status.projects)],
  ['stages', String(status.stages)],
  ['kinds', 'web · api · hybrid · db · a11y'],
  ['version', `v${status.version}`],
];
</script>

<template>
  <div class="cova-status" role="note" aria-label="COVA status">
    <span class="cova-status__led" aria-hidden="true"></span>
    <span class="cova-status__label">SYSTEMS NOMINAL</span>
    <template v-for="[key, value] in readout" :key="key">
      <span class="cova-status__sep" aria-hidden="true">|</span>
      <span class="cova-status__pair">
        <span class="cova-status__key">{{ key.toUpperCase() }}:</span> {{ value }}
      </span>
    </template>
  </div>
</template>

<style scoped>
.cova-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  margin: 0 auto 40px;
  padding: 10px 16px;
  max-width: 1152px;
  border: 1px solid var(--cova-line);
  border-radius: 8px;
  background: var(--cova-panel);
  font-family: var(--vp-font-family-mono);
  font-size: 12px;
  letter-spacing: 0.04em;
  color: var(--vp-c-text-2);
}

@media (min-width: 640px) {
  .cova-status {
    margin: 0 48px 48px;
  }
}

@media (min-width: 960px) {
  .cova-status {
    margin: 0 64px 56px;
  }
}

@media (min-width: 1280px) {
  .cova-status {
    margin: 0 auto 56px;
  }
}

.cova-status__led {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--cova-ok);
  box-shadow: 0 0 8px var(--cova-ok);
  animation: cova-pulse 2.4s ease-in-out infinite;
}

.cova-status__label {
  color: var(--cova-ok);
  font-weight: 600;
}

.cova-status__sep {
  color: var(--vp-c-text-3);
}

.cova-status__key {
  color: var(--vp-c-brand-1);
}

@keyframes cova-pulse {
  50% {
    opacity: 0.35;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cova-status__led {
    animation: none;
  }
}
</style>
