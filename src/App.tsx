import { useEffect, useState, useCallback, FormEvent } from 'react'
import { createClient } from '@supabase/supabase-js'
import { Aprovacoes, CnpjLoja, Isencao, Relatorio, Usuarios } from './Gestao'
export const db = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, { db: { schema: 'pc' } })
type Car = { id: string; codigo: number; placa: string; modelo: string; cor: string; entrada: string; isencao: string | null; devido: number | null; pago: number; pedido: string | null }
const R = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const btn = 'w-full rounded-xl p-4 text-lg font-bold disabled:opacity-40 '
const main = btn + 'bg-yellow-400 text-slate-900'
const inp = 'w-full rounded-lg border-2 border-slate-300 bg-white p-3 text-lg text-slate-900'
const Placa = ({ v }: { v: string }) => <span className="inline-block overflow-hidden rounded-md border-2 border-slate-900 bg-white text-center text-slate-900"><span className="block h-2 bg-blue-700" /><b className="block px-3 text-2xl tracking-widest">{v}</b></span>

export default function App() {
  const [me, setMe] = useState<any>(undefined)
  const load = useCallback(async () => {
    const { data: { session } } = await db.auth.getSession()
    if (!session) return setMe(null)
    const { data } = await db.from('profiles').select().eq('id', session.user.id).single()
    setMe(data)
  }, [])
  useEffect(() => { load() }, [load])
  if (me === undefined) return <p className="p-6">Carregando…</p>
  if (!me) return <form className="mx-auto max-w-sm space-y-3 p-6 pt-16" onSubmit={async (e: any) => {
    e.preventDefault()
    const { error } = await db.auth.signInWithPassword({ email: e.target.email.value, password: e.target.senha.value })
    error ? alert('E-mail ou senha incorretos') : load()
  }}><div className="placa-p">P</div><h1 className="placar text-center">Estacionamento Caxias Center</h1><input name="email" type="email" placeholder="E-mail" className={inp} /><input name="senha" type="password" placeholder="Senha" className={inp} /><button className={main}>Entrar</button></form>
  if (!me.ativo) return <p className="p-6">Acesso aguardando liberação do administrador.</p>
  return <Painel me={me} sair={async () => { await db.auth.signOut({ scope: 'local' }); setMe(null) }} />
}

const icones: Record<string, string> = { Painel: 'M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z', 'Pátio': 'M3 13l2-6h14l2 6v5H3zM7 18v2M17 18v2M3 13h18', Entrada: 'M12 5v14M5 12h14', 'Relatórios': 'M5 20V10M12 20V4M19 20v-7', Admin: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-4 4-6 8-6s7 2 8 6' }

function Painel({ me, sair }: { me: any; sair: () => void }) {
  const abas = ({ admin: ['Painel', 'Pátio', 'Entrada', 'Relatórios', 'Admin'], entrada: ['Entrada', 'Pátio'], cobrador: ['Pátio'], loja: ['Pátio'], gerente: ['Painel', 'Pátio', 'Entrada', 'Relatórios'] } as any)[me.role] as string[]
  const [aba, setAba] = useState(abas[0]), [cars, setCars] = useState<Car[]>([]), [cap, setCap] = useState<any>(null)
  const [on, setOn] = useState(navigator.onLine), [busca, setBusca] = useState(''), [filtro, setFiltro] = useState('todos'), [sel, setSel] = useState<string | null>(null), [aviso, setAviso] = useState('')
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([db.rpc('patio'), db.from('parking_settings').select().single()])
    if (a.data) setCars(a.data); if (b.data) setCap(b.data)
  }, [])
  useEffect(() => {
    load()
    const ch = db.channel('patio').on('postgres_changes', { event: '*', schema: 'pc' }, (p: any) => {
      load()
      if (p.table === 'notifications') {
        setAviso(p.new.texto); navigator.vibrate?.(200)
        if (window.Notification?.permission === 'granted') navigator.serviceWorker.ready.then(r => r.showNotification(p.new.texto))
      }
    }).subscribe()
    const net = () => { setOn(navigator.onLine); load() }
    addEventListener('online', net); addEventListener('offline', net)
    const t = setInterval(load, 30000)
    return () => { db.removeChannel(ch); clearInterval(t); removeEventListener('online', net); removeEventListener('offline', net) }
  }, [load])
  async function run(fn: string, args: object) {
    if (!navigator.onLine) { alert('Sem internet. Nada foi gravado.'); return null }
    const { data, error } = await db.rpc(fn, args)
    if (error) { alert(error.message); return null }
    load(); return data ?? true
  }
  const pendente = (c: Car) => (c.devido ?? 0) > 0
  const chefe = me.role === 'admin' || me.role === 'gerente'
  const caixa = chefe || me.role === 'cobrador'
  const lista = cars.filter(c => c.placa.includes(busca) && (!caixa || filtro === 'todos' || (filtro === 'pendentes' ? pendente(c) : !pendente(c) && (!!c.isencao || c.pago > 0))))
  function pagar(c: Car, forma: string) {
    if (confirm(`Receber ${R(c.devido!)} em ${forma} de ${c.placa}?`)) run('pagar', { p_id: c.id, p_forma: forma, p_valor: c.devido })
  }
  function autorizar(c: Car) {
    const motivo = prompt('Motivo da liberação sem pagamento')
    if (motivo) run('autorizar', { p_id: c.id, p_motivo: motivo })
  }
  return <div className="app">
    <header className="topo sticky top-0 p-4 text-white">
      <div className="flex justify-between"><b>{me.role === 'loja' ? 'CHINA CENTER' : 'Caxias Center'}</b><span>{on ? '🟢 Online' : '🔴 Sem internet'}</span></div>
      {cap && <div className="barra"><i style={{ width: `${Math.min(100, cars.length * 100 / cap.capacidade)}%` }} /></div>}
      {cap && <p className={cars.length * 100 >= cap.capacidade * cap.alerta_pct ? 'text-yellow-300' : ''}>{cars.length} no pátio, {cap.capacidade - cars.length} vagas livres ({Math.round(cars.length * 100 / cap.capacidade)}%)</p>}
      {caixa && <p>{cars.filter(pendente).length} pendentes, {cars.filter(c => !pendente(c) && c.pago > 0).length} pagos</p>}
      <div className="flex gap-4 text-sm underline"><button onClick={() => Notification.requestPermission()}>Ativar avisos</button><button onClick={sair}>Sair da conta</button></div>
    </header>
    {aviso && <button onClick={() => setAviso('')} className="w-full bg-yellow-300 p-3 font-bold text-slate-900">{aviso}</button>}
    <main className="space-y-3 p-3">
      {chefe && (aba === 'Painel' || aba === 'Pátio') && <Aprovacoes sinal={cars} done={load} />}
      {aba === 'Painel' && <Relatorio aoVivo sinal={cars} />}
      {aba === 'Relatórios' && <Relatorio sinal={0} />}
      {aba === 'Admin' && <CnpjLoja cap={cap} reload={load} />}
      {aba === 'Admin' && <Usuarios eu={me.id} />}
      {aba === 'Entrada' && <Entrada run={run} />}
      {aba === 'Admin' && <Admin cap={cap} reload={load} />}
      {aba === 'Pátio' && <>
        <input className={inp} placeholder="Buscar placa" autoCapitalize="characters" value={busca} onChange={e => setBusca(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
        {caixa && <div className="flex gap-2">{['todos', 'pendentes', 'pagos'].map(f => <button key={f} onClick={() => setFiltro(f)} className={'flex-1 rounded-lg p-2 capitalize ' + (f === filtro ? 'bg-slate-900 text-white' : 'bg-slate-200 text-slate-900')}>{f}</button>)}</div>}
        {!lista.length && <p>Nenhum veículo encontrado.</p>}
        <div className="grid items-start gap-3 md:grid-cols-2">{lista.map(c => { const min = Math.max(0, Math.floor((Date.now() - +new Date(c.entrada)) / 60000)); return <article key={c.id} className={'veiculo ' + (min < 5 ? 'novo' : '')}>
          <button className="w-full text-left" onClick={() => setSel(sel === c.id ? null : c.id)}>
            <Placa v={c.placa} /> {min < 5 && <b>Novo</b>}
            <p>{c.modelo} {c.cor}, ticket {c.codigo}</p>
            <p>Entrou {new Date(c.entrada).toLocaleTimeString('pt-BR', { timeStyle: 'short' })}, há {Math.floor(min / 60)}h{String(min % 60).padStart(2, '0')}</p>
            {c.pedido === 'pendente' && !c.isencao && <span className="selo isento">Aguardando aprovação</span>} <span className={'selo ' + (c.isencao ? 'isento' : pendente(c) ? 'deve' : c.pago > 0 ? 'pago' : '')}>{c.isencao ? `Isento (${c.isencao})` : !caixa ? 'Sem isenção' : pendente(c) ? `A pagar ${R(c.devido!)}` : c.pago > 0 ? 'Pago' : 'Na tolerância, ainda não pago'}</span>
          </button>
          {sel === c.id && <div className="mt-2 space-y-2">
            {(me.role === 'loja' || me.role === 'cobrador' || chefe) && !c.isencao && c.pedido !== 'pendente' && <Isencao id={c.id} done={load} />}
            {caixa && pendente(c) && <div className="grid grid-cols-2 gap-2">{['dinheiro', 'pix', 'debito', 'credito'].map(f => <button key={f} className={btn + 'bg-slate-200 capitalize'} onClick={() => pagar(c, f)}>{f}</button>)}</div>}
            {chefe && !c.isencao && <button className="botao claro" onClick={() => autorizar(c)}>Autorizar liberação sem pagamento</button>}
            {caixa && <button className={btn + 'bg-slate-900 text-white'} disabled={pendente(c) || (!chefe && !c.isencao && !c.pago)} onClick={() => confirm(`Saída de ${c.placa}\nPermanência: ${min} min\nHorário: ${new Date().toLocaleTimeString('pt-BR')}\n${c.isencao ? 'Isento' : c.pago > 0 ? 'Pago' : 'Sem cobrança (tolerância)'}. Confirmar?`) && run('registrar_saida', { p_id: c.id })}>{c.isencao ? 'Finalizar isento e liberar saída' : c.pago > 0 ? 'Liberar saída' : chefe ? 'Liberar saída sem cobrança' : 'Exige pagamento ou gerente'}</button>}
          </div>}
        </article> })}</div>
      </>}
    </main>
    <nav className="menu">{abas.map(a => <button key={a} onClick={() => setAba(a)} className={a === aba ? 'ativo' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d={icones[a]} /></svg>{a}</button>)}</nav>
  </div>
}

function Entrada({ run }: { run: (f: string, a: object) => Promise<any> }) {
  const vazio = { p_placa: '', p_tipo: 'carro', p_modelo: '', p_cor: '', p_obs: '' }
  const [f, setF] = useState(() => ({ ...vazio, ...JSON.parse(localStorage.getItem('rascunho') || '{}') })), [busy, setBusy] = useState(false)
  useEffect(() => localStorage.setItem('rascunho', JSON.stringify(f)), [f])
  const campo = (k: string, nome: string) => <input className={inp} placeholder={nome} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} />
  const [achou, setAchou] = useState('')
  async function placa(v: string) {
    const pl = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7)
    setF((a: typeof vazio) => a.p_placa === pl ? a : { ...a, p_placa: pl, p_modelo: '', p_cor: '' }); setAchou('')
    if (pl.length < 7) return
    const { data } = await db.from('vehicles').select().eq('placa', pl).maybeSingle()
    if (!data) {
      setAchou('Consultando a placa…')
      const { data: v, error } = await db.functions.invoke('placa', { body: { placa: pl } })
      if (error || !v) return setAchou('Consulta sem resultado: preencha os dados')
      setF((a: typeof vazio) => a.p_placa === pl ? { ...a, p_modelo: a.p_modelo || v.modelo, p_cor: a.p_cor || v.cor } : a)
      return setAchou('Dados encontrados: confira o carro e o tipo do veículo')
    }
    setF((a: typeof vazio) => a.p_placa === pl ? { ...a, p_tipo: data.tipo, p_modelo: data.modelo ?? '', p_cor: data.cor ?? '' } : a); setAchou('Veículo já cadastrado, confira os dados')
  }
  async function salvar(e: FormEvent) {
    e.preventDefault(); setBusy(true)
    const cod = await run('registrar_entrada', f); setBusy(false)
    if (cod) { alert(`Entrada confirmada: ${f.p_placa}, ticket ${cod}`); setF(vazio) }
  }
  return <form onSubmit={salvar} className="space-y-3">
    <input required maxLength={8} autoCapitalize="characters" autoCorrect="off" className={inp + ' text-center !text-3xl font-black uppercase'} placeholder="PLACA" value={f.p_placa} onChange={e => placa(e.target.value)} />
    {achou && <p className="selo">{achou}</p>}
    {achou.startsWith('Primeira') && <a className="botao claro block text-center" href={`https://placadata.com/consulta-placa/?placa=${f.p_placa}`} target="_blank" rel="noreferrer" onClick={() => { navigator.clipboard?.writeText(f.p_placa) }}>Consultar placa</a>}
    {f.p_placa.length === 7 && !achou.startsWith('Veículo já') && <div className="space-y-1">
      <button type="button" className="botao claro" onClick={() => { navigator.clipboard?.writeText(f.p_placa).catch(() => {}); window.open('https://placadata.com/consulta-placa/', '_blank', 'noopener') }}>Consultar placa (copia e abre o site)</button>
      <a className="block text-center underline" target="_blank" rel="noopener noreferrer" href="https://puxarplaca.com/consulta/placa/">Não achou? Tentar no PuxarPlaca</a>
    </div>}
    <select className={inp} value={f.p_tipo} onChange={e => setF({ ...f, p_tipo: e.target.value })}><option value="carro">Carro</option><option value="moto">Moto</option><option value="caminhonete">Caminhonete</option><option value="outro">Outro</option></select>
    {campo('p_modelo', 'Marca e modelo')}{campo('p_cor', 'Cor')}{campo('p_obs', 'Observações')}
    <button disabled={busy} className={main}>Nova entrada</button>
  </form>
}

function Admin({ cap, reload }: { cap: any; reload: () => void }) {
  const [rules, setRules] = useState<any[]>([]), [dia, setDia] = useState(new Date().toLocaleDateString('sv'))
  const get = () => db.from('pricing_rules').select().order('nome').then(r => setRules(r.data ?? []))
  useEffect(() => { get() }, [])
  async function salvar(tabela: string, id: string, k: string, v: string) {
    const { error } = await db.from(tabela).update({ [k]: v === '' ? null : Number(v) }).eq('id', id)
    if (error) alert(error.message); reload(); get()
  }
  async function csv() {
    const de = new Date(dia + 'T00:00'), ate = new Date(+de + 864e5)
    const { data, error } = await db.from('payments').select('criado_em,valor,forma,estornado_em,parking_sessions(placa,entrada,saida)').gte('criado_em', de.toISOString()).lt('criado_em', ate.toISOString())
    if (error) return alert(error.message)
    const linhas = data.map((p: any) => [p.parking_sessions.placa, p.parking_sessions.entrada, p.parking_sessions.saida, p.criado_em, p.forma, p.valor, p.estornado_em].join(';'))
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['placa;entrada;saida;pago_em;forma;valor;estornado_em\n' + linhas.join('\n')])); a.download = `caixa-${dia}.csv`; a.click()
  }
  const num = (t: string, o: any, k: string, nome: string) => <label className="block text-sm">{nome}<input type="number" className={inp} defaultValue={o[k] ?? ''} onBlur={e => e.target.value !== String(o[k] ?? '') && salvar(t, o.id, k, e.target.value)} /></label>
  return <>
    {cap && <>{num('parking_settings', cap, 'capacidade', 'Capacidade total')}{num('parking_settings', cap, 'alerta_pct', 'Alerta de ocupação (%)')}{num('parking_settings', cap, 'compra_minima', 'Compra mínima para isenção (R$)')}</>}
    {rules.map(r => <details key={r.id} className="rounded-lg border p-3"><summary className="font-bold">Tarifa: {r.nome}</summary>{[['valor_inicial', 'Valor inicial'], ['minutos_incluidos', 'Minutos incluídos'], ['valor_hora', 'Hora adicional'], ['tolerancia', 'Tolerância (min)'], ['diaria', 'Diária'], ['maximo', 'Cobrança máxima']].map(([k, n]) => <div key={k}>{num('pricing_rules', r, k, n)}</div>)}</details>)}
    <input type="date" className={inp} value={dia} onChange={e => setDia(e.target.value)} /><button className={main} onClick={csv}>Baixar caixa do dia (CSV)</button>
  </>
}
