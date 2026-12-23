import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const resp = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    // só funcionários liberados podem gastar a cota
    const db = createClient(Deno.env.get('SUPABASE_URL')!, req.headers.get('apikey')!, { db: { schema: 'pc' }, global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
    const { data: papel } = await db.rpc('meu_papel')
    if (!['admin', 'gerente', 'entrada'].includes(papel)) return resp({ erro: 'Sem permissão' }, 403)
    const { placa } = await req.json()
    if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(placa)) return resp({ erro: 'Placa inválida' }, 400)
    const r = await fetch(`https://beta.falcon-server.com.br/data-hub/private/v1/vehicles/${placa}/search`, {
      headers: { Authorization: `Bearer ${Deno.env.get('FALCON_TOKEN')}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    })
    if (!r.ok) return resp({ erro: r.status === 402 ? 'Cota diária de placas esgotada' : 'Placa não encontrada ou serviço indisponível' }, r.status)
    const { data } = await r.json()
    return resp({ modelo: [data.marca, data.modelo].filter(Boolean).join(' '), cor: data.cor ?? '' })
  } catch {
    return resp({ erro: 'Consulta indisponível' }, 502)
  }
})
