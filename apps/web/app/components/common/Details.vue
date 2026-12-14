<script setup lang="ts">
import { X } from 'lucide-vue-next';

/** A sheet that slides up from the bottom of the phone with the longer story of one thing on the screen: an attribute, a skill, a spell, an item. Closes on the backdrop, the button or Escape. */
const props = defineProps<{ open: boolean; title: string; eyebrow?: string }>();
const emit = defineEmits<{ close: [] }>();
const closeBtn = ref<HTMLButtonElement | null>(null);

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    await nextTick();
    closeBtn.value?.focus();
  },
);
function onKey(e: KeyboardEvent) {
  if (props.open && e.key === 'Escape') emit('close');
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <Teleport to="body">
    <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition duration-200" leave-active-class="transition duration-150">
      <div v-if="open" class="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4" @click.self="emit('close')">
        <section class="panel max-h-[85dvh] w-full max-w-md animate-rise overflow-y-auto rounded-t-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-3xl" role="dialog" aria-modal="true" :aria-label="title">
          <header class="mb-3 flex items-start gap-3">
            <div class="min-w-0 flex-1">
              <p v-if="eyebrow" class="eyebrow">{{ eyebrow }}</p>
              <h2 class="font-serif text-2xl font-semibold leading-tight">{{ title }}</h2>
            </div>
            <button ref="closeBtn" type="button" class="grid size-11 shrink-0 place-items-center rounded-full text-parchment-mute transition hover:text-parchment active:scale-95" aria-label="Zamknij" @click="emit('close')"><X class="size-5" /></button>
          </header>
          <slot />
        </section>
      </div>
    </Transition>
  </Teleport>
</template>
