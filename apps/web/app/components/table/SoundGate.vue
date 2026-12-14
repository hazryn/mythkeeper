<script setup lang="ts">
import { Volume2 } from 'lucide-vue-next';

defineEmits<{ unlock: [] }>();
</script>

<template>
  <div class="absolute inset-0 z-50 grid place-items-center bg-ink-950/70 backdrop-blur-md">
    <button class="group flex flex-col items-center gap-5 rounded-3xl p-10 text-center" @click="$emit('unlock')">
      <span class="grid size-28 place-items-center rounded-full border border-ember/40 bg-ember/10 shadow-[0_0_60px_-10px] shadow-ember/50 transition group-hover:scale-105">
        <Volume2 class="size-12 text-ember" />
      </span>
      <span class="font-serif text-4xl font-semibold">Włącz dźwięk stołu</span>
      <span class="max-w-md text-lg text-parchment-dim">Przeglądarka pozwala grać muzykę i głosy dopiero po kliknięciu. Jedno kliknięcie wystarczy na całą sesję.</span>
    </button>
  </div>
</template>
