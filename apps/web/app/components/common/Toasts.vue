<script setup lang="ts">
import { CircleAlert, CircleCheck, Eye, Info, X } from 'lucide-vue-next';

const { toasts, dismiss } = useToast();
const icons = { info: Info, error: CircleAlert, success: CircleCheck, secret: Eye };
</script>

<template>
  <div class="pointer-events-none fixed inset-x-0 top-0 z-[100] flex flex-col items-center gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]" aria-live="polite">
    <TransitionGroup enter-from-class="opacity-0 -translate-y-3" leave-to-class="opacity-0" enter-active-class="transition duration-300" leave-active-class="transition duration-200">
      <div
        v-for="t in toasts"
        :key="t.id"
        class="panel pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl px-4 py-3"
        :class="{ 'border-blood/50!': t.kind === 'error', 'border-echo/50!': t.kind === 'secret' }"
        role="status"
      >
        <component :is="icons[t.kind]" class="mt-0.5 size-5 shrink-0" :class="{ 'text-blood': t.kind === 'error', 'text-moss': t.kind === 'success', 'text-echo': t.kind === 'secret', 'text-ember': t.kind === 'info' }" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <p v-if="t.title" class="eyebrow mb-0.5">{{ t.title }}</p>
          <p class="text-[15px] leading-snug" :class="t.kind === 'secret' ? 'font-serif text-lg italic' : ''">{{ t.text }}</p>
        </div>
        <button class="-m-2 grid size-10 shrink-0 place-items-center text-parchment-mute hover:text-parchment" aria-label="Zamknij" @click="dismiss(t.id)">
          <X class="size-4" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>
