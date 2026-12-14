<script setup lang="ts">
import QRCode from 'qrcode';

const props = defineProps<{ value: string; size?: number }>();
const svg = ref('');

watchEffect(async () => {
  svg.value = await QRCode.toString(props.value, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#12100d', light: '#ede1c7' } });
});
</script>

<template>
  <div class="overflow-hidden rounded-xl bg-parchment p-1.5 shadow-lg shadow-black/50 [&>svg]:block [&>svg]:size-full" :style="{ width: `${size ?? 180}px`, height: `${size ?? 180}px` }" role="img" :aria-label="`Kod QR: ${value}`" v-html="svg" />
</template>
