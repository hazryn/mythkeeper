<script setup lang="ts">
const { current, answer } = useConfirm();
const confirmBtn = ref<HTMLButtonElement | null>(null);

watch(current, async (c) => {
  if (c) {
    await nextTick();
    confirmBtn.value?.focus();
  }
});

function onKey(e: KeyboardEvent) {
  if (current.value && e.key === 'Escape') answer(false);
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition duration-200" leave-active-class="transition duration-150">
    <div v-if="current" class="fixed inset-0 z-[90] grid place-items-end bg-black/60 p-4 backdrop-blur-sm sm:place-items-center" @click.self="answer(false)">
      <div class="panel w-full max-w-sm animate-rise rounded-3xl p-6" role="alertdialog" aria-modal="true" :aria-label="current.title">
        <h2 class="font-serif text-2xl font-semibold">{{ current.title }}</h2>
        <p v-if="current.text" class="mt-2 text-parchment-dim">{{ current.text }}</p>
        <div class="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button class="btn btn-ghost" @click="answer(false)">{{ current.cancelLabel ?? 'Anuluj' }}</button>
          <button ref="confirmBtn" class="btn" :class="current.danger ? 'bg-blood text-white' : 'btn-primary'" @click="answer(true)">{{ current.confirmLabel ?? 'Tak' }}</button>
        </div>
      </div>
    </div>
  </Transition>
</template>
