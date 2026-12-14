<script setup lang="ts">
const props = defineProps<{ campaignId: string; seatNo: number; title: string; cover: string | null }>();
const emit = defineEmits<{ joined: [name: string] }>();
const api = useApi();
const toast = useToast();
const name = ref(localStorage.getItem('mk-player-name') ?? '');
const busy = ref(false);

async function join() {
  const n = name.value.trim();
  if (!n) return;
  busy.value = true;
  try {
    await api.post(`/campaigns/${props.campaignId}/seats/${props.seatNo}/join`, { playerName: n });
    localStorage.setItem('mk-player-name', n);
    emit('joined', n);
  } catch (e) {
    toast.error((e as Error).message);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="relative flex min-h-dvh flex-col justify-end overflow-hidden px-6 pb-[max(2rem,env(safe-area-inset-bottom))]">
    <img v-if="cover" :src="cover" alt="" class="absolute inset-0 size-full animate-kenburns object-cover opacity-50" />
    <div class="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/85 to-ink-950/20" />
    <form class="relative animate-rise" @submit.prevent="join">
      <p class="eyebrow text-ember!">Miejsce {{ seatNo }} przy stole</p>
      <h1 class="mt-2 font-serif text-5xl font-semibold leading-none">{{ title }}</h1>
      <p class="mt-3 text-parchment-dim">Ten telefon będzie twoją kartą postaci i mikrofonem. Mistrz Gry zapyta resztę.</p>
      <label class="mt-8 block">
        <span class="mb-2 block font-medium">Jak nazywa się twój bohater?</span>
        <input v-model="name" class="field text-lg" autocomplete="off" maxlength="40" placeholder="np. Nyx" enterkeyhint="go" />
      </label>
      <button class="btn btn-primary mt-4 h-14 w-full text-lg" :disabled="busy || !name.trim()">{{ busy ? 'Siadam…' : 'Siadam przy stole' }}</button>
    </form>
  </div>
</template>
