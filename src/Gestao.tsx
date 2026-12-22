import { useEffect, useState } from 'react'
import { db } from './App'
const R = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const H = (d?: string) => d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''
const local = (d: Date) => new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
const inicio = (mes = false) => { const d = new Date(); d.setHours(0, 0, 0, 0); if (mes) d.setDate(1); return local(d) }
const fim = () => local(new Date(new Date().setHours(23, 59, 0, 0)))

export function Isencao({ id, done }: { id: string; done: () => void }) {
  const [co, setCo] = useState(''), [valor, setValor] = useState(''), [foto, setFoto] = useState<File>(), [busy, setBusy] = useState(false)
  async function enviar() {
    if (!co || !valor || !foto) return alert('Preencha o C.O., o valor e a foto da nota')
    setBusy(true)
    const nome = `${id}/${Date.now()}.${foto.name.split('.').pop()}`
    const up = await db.storage.from('notas').upload(nome, foto)
    const { error } = up.error ? up : await db.rpc('isentar_loja', { p_id: id, p_cupom: co, p_valor: Number(valor.replace(',', '.')), p_foto: nome })
    setBusy(false)
    if (error) alert(error.message); else { alert('Isenção registrada'); done() }
  }
  return <div className="space-y-2">
    <input className="campo" placeholder="C.O. da nota" value={co} onChange={e => setCo(e.target.value)} />
    <input className="campo" inputMode="decimal" placeholder="Valor da compra (R$)" value={valor} onChange={e => setValor(e.target.value)} />
    <label className="block font-semibold">Foto da NFC-e<input type="file" accept="image/*" capture="environment" className="campo" onChange={e => setFoto(e.target.files?.[0])} /></label>
    <button disabled={busy} className="botao" onClick={enviar}>Isentar estacionamento</button>
  </div>
}

export function Relatorio({ aoVivo, sinal }: { aoVivo?: boolean; sinal: unknown }) {
  const [de, setDe] = useState(inicio()), [ate, setAte] = useState(fim()), [d, setD] = useState<any>(null)
  async function buscar() {
    const { data, error } = await db.rpc('relatorio', { p_de: new Date(aoVivo ? inicio() : de).toISOString(), p_ate: new Date(+new Date(aoVivo ? fim() : ate) + 59999).toISOString() })
    if (error) alert(error.message); else setD(data)
  }
  useEffect(() => { buscar() }, [sinal])
  const pg: any[] = d?.pagamentos.filter((p: any) => !p.estornado) ?? [], ss: any[] = d?.sessoes ?? []
  const noPeriodo = (x?: string) => !!x && +new Date(x) >= +new Date(aoVivo ? inicio() : de) && +new Date(x) <= +new Date(aoVivo ? fim() : ate) + 59999
  const saidas = ss.filter(s => noPeriodo(s.saida))
  const media = saidas.length ? Math.round(saidas.reduce((t, s) => t + (+new Date(s.saida) - +new Date(s.entrada)) / 60000, 0) / saidas.length) : 0
  const tiles = [['Faturamento', R(pg.reduce((t, p) => t + p.valor, 0))], ['Entradas', ss.filter(s => noPeriodo(s.entrada)).length], ['Saídas', saidas.length], ['Isentos pela loja', ss.filter(s => s.isencao === 'loja').length], ['Cortesias', ss.filter(s => s.isencao === 'cortesia').length], ['Estornos', (d?.pagamentos.length ?? 0) - pg.length], ['Permanência média', `${media} min`]]
  async function nota(caminho: string) {
    const janela = window.open()
    const { data } = await db.storage.from('notas').createSignedUrl(caminho, 120)
    if (data && janela) janela.location.href = data.signedUrl
  }
  function csv() {
    const linhas = [['Placa', 'Entrada', 'Saída', 'Isenção', 'C.O.', 'Compra'], ...ss.map(s => [s.placa, H(s.entrada), H(s.saida), s.isencao, s.cupom, s.valor_compra]), [], ['Placa', 'Pago em', 'Forma', 'Valor', 'Operador', 'Estornado'], ...d.pagamentos.map((p: any) => [p.placa, H(p.em), p.forma, String(p.valor).replace('.', ','), p.operador, p.estornado ? 'sim' : ''])]
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + linhas.map(l => l.map((v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\n')])); a.download = 'relatorio-caxias-center.csv'; a.click()
  }
  return <div className="space-y-3">
    {!aoVivo && <>
      <div className="flex gap-2"><button className="botao claro" onClick={() => { setDe(inicio()); setAte(fim()) }}>Hoje</button><button className="botao claro" onClick={() => { setDe(inicio(true)); setAte(fim()) }}>Este mês</button></div>
      <label className="block">De<input type="datetime-local" className="campo" value={de} onChange={e => setDe(e.target.value)} /></label>
      <label className="block">Até<input type="datetime-local" className="campo" value={ate} onChange={e => setAte(e.target.value)} /></label>
      <button className="botao" onClick={buscar}>Gerar relatório</button>
    </>}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{tiles.map(([n, v]) => <div key={n} className="cartao"><span>{n}</span><b className="placar">{v}</b></div>)}</div>
    <div className="cartao">{['dinheiro', 'pix', 'debito', 'credito', 'outros'].map(f => <p key={f} className="flex justify-between capitalize">{f}<b>{R(pg.filter(p => p.forma === f).reduce((t, p) => t + p.valor, 0))}</b></p>)}</div>
    <div className="cartao"><h2 className="placar">Caixa por operador</h2>{[...new Set(pg.map(p => p.operador))].map(o => <p key={o} className="flex justify-between">{o}<b>{R(pg.filter(p => p.operador === o).reduce((t, p) => t + p.valor, 0))}</b></p>)}</div>
    <h2 className="placar">{aoVivo ? 'Últimas operações' : 'Movimento'}</h2>
    {ss.slice(0, aoVivo ? 8 : undefined).map(s => <div key={s.id} className="cartao"><b>{s.placa}</b> {s.status === 'aberta' ? 'no pátio' : 'saiu'}<p>{H(s.entrada)} até {H(s.saida) || 'agora'}</p>{s.isencao && <p>Isenção: {s.isencao} {s.cupom && `C.O. ${s.cupom}`}<br />{s.motivo}</p>}{s.foto_nota && <button className="underline" onClick={() => nota(s.foto_nota)}>Ver foto da nota</button>}</div>)}
    {!aoVivo && d && <button className="botao" onClick={csv}>Baixar para Excel (CSV)</button>}
  </div>
}

export function Usuarios({ eu }: { eu: string }) {
  const [u, setU] = useState<any[]>([])
  const ler = () => db.from('profiles').select().order('nome').then(r => setU(r.data ?? []))
  useEffect(() => { ler() }, [])
  const mudar = async (id: string, v: object) => { const { error } = await db.from('profiles').update(v).eq('id', id); if (error) alert(error.message); ler() }
  return <><h2 className="placar">Funcionários</h2>{u.map(p => <div key={p.id} className="cartao space-y-2"><b>{p.nome}</b>
    <select disabled={p.id === eu} className="campo" value={p.role} onChange={e => mudar(p.id, { role: e.target.value })}>{['admin', 'gerente', 'entrada', 'cobrador', 'loja'].map(r => <option key={r}>{r}</option>)}</select>
    {[['ativo', 'Acesso liberado']].map(([k, n]) => <label key={k} className="flex gap-2"><input type="checkbox" disabled={p.id === eu} checked={p[k]} onChange={e => mudar(p.id, { [k]: e.target.checked })} />{n}</label>)}
  </div>)}</>
}
