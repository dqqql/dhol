export function corsFor(origin: string | null, methods: string, allowedHeaders: string) {
  return (response: Response): Response => {
    if (!origin) return response
    const headers = new Headers(response.headers)
    headers.set('Access-Control-Allow-Origin', origin)
    headers.set('Access-Control-Allow-Methods', methods)
    headers.set('Access-Control-Allow-Headers', allowedHeaders)
    headers.set('Vary', 'Origin')
    return new Response(response.body, { status: response.status, headers })
  }
}
