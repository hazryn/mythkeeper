export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string | string[] };
    const m = Array.isArray(body.message) ? body.message.join(', ') : body.message;
    if (m && res.status < 500) return m;
  } catch {
    /* not JSON */
  }
  return res.status >= 500 ? 'Serwer ma problem. Spróbuj za chwilę.' : `Błąd ${res.status}`;
}

/** Thin fetch wrapper for the Mythkeeper API; errors become ApiError with a Polish, human message. */
export function useApi() {
  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`/api${path}`, {
        method,
        headers: body instanceof FormData || body === undefined ? undefined : { 'content-type': 'application/json' },
        body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError('Brak połączenia z serwerem gry.', 0);
    }
    if (!res.ok) throw new ApiError(await readError(res), res.status);
    if (res.status === 204) return undefined as T;
    const type = res.headers.get('content-type') ?? '';
    return (type.includes('json') ? await res.json() : await res.blob()) as T;
  }
  return {
    get: <T>(p: string) => request<T>('GET', p),
    post: <T>(p: string, b?: unknown) => request<T>('POST', p, b ?? {}),
    put: <T>(p: string, b?: unknown) => request<T>('PUT', p, b ?? {}),
    del: <T>(p: string) => request<T>('DELETE', p),
  };
}
