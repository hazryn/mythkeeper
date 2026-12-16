/** Sends what the player says (voice, text or a tapped option) to the table. */
export function useSay(campaignId: string, seatNo: number) {
  const api = useApi();
  const toast = useToast();
  const sending = ref(false);
  /** The next thing the player says is a question to the GM out of the story (no action, no time passing); it switches off once sent. */
  const asking = ref(false);

  async function send(body: FormData | { text?: string; option?: string; ask?: boolean }, quietly = false): Promise<boolean> {
    sending.value = true;
    if (asking.value) {
      if (body instanceof FormData) body.append('ask', '1');
      else if (!body.option) body.ask = true;
      asking.value = false;
    }
    try {
      const r = await api.post<{ text: string; ignored?: 'noise' | 'echo' | 'crosstalk' | 'ended' | 'away' }>(`/campaigns/${campaignId}/seats/${seatNo}/say`, body);
      if (body instanceof FormData) {
        // An open microphone hears a lot that is not meant for the GM; dropping it is normal, not an error to bother the player with.
        if (!r.text || r.ignored) {
          if (!quietly) toast.info('Nic nie usłyszałem. Przytrzymaj przycisk i mów wyraźnie.');
          return false;
        }
      }
      if ('vibrate' in navigator) navigator.vibrate(30);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      sending.value = false;
    }
  }

  return {
    sending,
    asking,
    sendText: (text: string) => send({ text }),
    sendOption: (option: string) => send({ option }),
    sendAudio: (blob: Blob) => {
      const form = new FormData();
      form.append('audio', blob, `speech.${blob.type.includes('mp4') ? 'm4a' : 'webm'}`);
      return send(form);
    },
    /** A sentence caught by the open microphone, with how loud it was on this phone. */
    sendSpeech: (blob: Blob, level: number) => {
      const form = new FormData();
      form.append('audio', blob, 'speech.wav');
      form.append('handsFree', '1');
      form.append('level', String(level));
      return send(form, true);
    },
  };
}
