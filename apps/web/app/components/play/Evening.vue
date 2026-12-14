<script setup lang="ts">
import { BookOpenText, MoonStar } from 'lucide-vue-next';

/** The evening's bookends from the phone: "Previously in..." and "That's it for tonight". The TV has the same in its corner menu. */
const props = defineProps<{ campaignId: string; busy: boolean }>();
const api = useApi();
const toast = useToast();
const { confirm } = useConfirm();
const sending = ref(false);

async function post(path: string) {
  sending.value = true;
  try {
    await api.post(`/campaigns/${props.campaignId}/${path}`);
  } catch (e) {
    toast.error((e as Error).message);
  } finally {
    sending.value = false;
  }
}

async function end() {
  const ok = await confirm({
    title: 'Kończymy na dziś?',
    text: 'Kronikarz zapisze, co się wydarzyło, a narrator zostawi was z haczykiem na następny raz. Można potem grać dalej.',
    confirmLabel: 'Kończymy',
  });
  if (ok) await post('session/end');
}
</script>

<template>
  <section class="mb-6" aria-label="Wieczór">
    <h3 class="eyebrow mb-2">Wieczór</h3>
    <div class="grid grid-cols-2 gap-2">
      <button class="btn btn-ghost min-h-12 justify-start px-3!" :disabled="busy || sending" @click="post('recap')">
        <BookOpenText class="size-4 text-echo" /> <span class="truncate">Poprzednio w…</span>
      </button>
      <button class="btn btn-ghost min-h-12 justify-start px-3!" :disabled="busy || sending" @click="end">
        <MoonStar class="size-4 text-ember" /> <span class="truncate">Kończymy na dziś</span>
      </button>
    </div>
  </section>
</template>
