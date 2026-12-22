/** The server's refusal, in words the person can read. */
export class ApiError extends Error {
  body: Record<string, unknown>

  constructor(message: string, body: Record<string, unknown>) {
    super(message)
    this.body = body
  }
}

/** Calls the server. Every failure is an Error whose message can be shown as it is. */
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, init)
  } catch {
    throw new Error('Could not reach Vesto. Check that it is running, then try again.')
  }
  const reply: unknown = await res.json().catch(() => null)
  if (res.ok) return reply as T
  const body = (reply ?? {}) as Record<string, unknown>
  throw new ApiError(typeof body.error === 'string' && body.error ? body.error : `Something went wrong (${res.status}). Try again.`, body)
}

export const api = <T>(path: string, method = 'GET', body?: unknown) =>
  request<T>(path, {
    method,
    ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })

export function sendForm<T>(method: string, path: string, fields: Record<string, string | File>) {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.append(name, value)
  return request<T>(path, { method, body: form })
}

export const sendPhoto = <T>(method: string, path: string, file: File, fields: Record<string, string> = {}) =>
  sendForm<T>(method, path, { ...fields, file })

export const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Try again.')
