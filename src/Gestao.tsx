import { useEffect, useRef, useState } from 'react'
import { db } from './App'
import jsQR from 'jsqr'
import { exportar } from './Exportar'
const R = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const H = (d?: string) => d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''
const local = (d: Date) => new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
const inicio = (mes = false) => { const d = new Date(); d.setHours(0, 0, 0, 0); if (mes) d.setDate(1); return local(d) }
const fim = () => local(new Date(new Date().setHours(23, 59, 0, 0)))

function Camera({ onFoto, onChave }: { onFoto: (f?: File) => void; onChave: (c: string) => void }) {
  const [stream, setStream] = useState<MediaStream | null>(null), [previa, setPrevia] = useState('')
  const video = useRef<HTMLVideoElement>(null), vivo = useRef(true)
  useEffect(() => { vivo.current = true; return () => { vivo.current = false } }, [])
  useEffect(() => { if (video.current) video.current.srcObject = stream; return () => stream?.getTracks().forEach(t => t.stop()) }, [stream])
  useEffect(() => () => { if (previa) URL.revokeObjectURL(previa) }, [previa])
  const [lido, setLido] = useState(false)
  useEffect(() => {
    if (!stream) return
    const c = document.createElement('canvas')
    const t = setInterval(() => {
      const v = video.current
      if (!v?.videoWidth) return
      c.width = v.videoWidth; c.height = v.videoHeight
      const x = c.getContext('2d', { willReadFrequently: true })!
      x.drawImage(v, 0, 0)
      const chave = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data.match(/\d{44}/)?.[0]
      if (chave) { onChave(chave); setLido(true) }
    }, 500)
    return () => clearInterval(t)
  }, [stream])
  async function abrir() {
    onFoto(undefined); setPrevia(''); onChave(''); setLido(false)
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      if (vivo.current) setStream(s); else s.getTracks().forEach(t => t.stop())
    } catch { alert('Não foi possível abrir a câmera. Permita o acesso à câmera nas configurações do navegador e tente de novo.') }
  }
  function tirar() {
    const v = video.current
    if (!v?.videoWidth) return
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    c.toBlob(b => { if (!b) return; onFoto(new File([b], 'nota.jpg', { type: 'image/jpeg' })); setPrevia(URL.createObjectURL(b)); setStream(null) }, 'image/jpeg', 0.8)
  }
  return <div className="space-y-2">
    {stream && <><video ref={video} autoPlay playsInline muted className="w-full rounded-lg bg-black" /><p className={'selo ' + (lido ? 'pago' : '')}>{lido ? 'QR Code lido' : 'Aproxime do QR Code até ler. Sem QR, vai para aprovação.'}</p><button type="button" className="botao" onClick={tirar}>Tirar foto</button></>}
    {previa && <img src={previa} alt="Foto da nota" className="w-full rounded-lg" />}
    {!stream && <button type="button" className="botao claro" onClick={abrir}>{previa ? 'Tirar outra foto' : 'Fotografar comprovante'}</button>}
  </div>
}

export function Isencao({ id, done }: { id: string; done: () => void }) {
  const [co, setCo] = useState(''), [valor, setValor] = useState(''), [foto, setFoto] = useState<File>(), [busy, setBusy] = useState(false), [chave, setChave] = useState('')
  async function enviar() {
    if (!valor || !foto || (!chave && !co)) return alert('Preencha o valor, tire a foto e, sem QR Code, informe o número')
    setBusy(true)
    const nome = `${id}/${Date.now()}.${foto.name.split('.').pop()}`
    const up = await db.storage.from('notas').upload(nome, foto)
    const { error } = up.error ? up : await db.rpc('isentar_loja', { p_id: id, p_cupom: chave ? null : co, p_chave: chave || null, p_valor: Number(valor.replace(',', '.')), p_foto: nome })
    setBusy(false)
    if (error) alert(error.message); else { alert('Comprovante enviado. Confira no carro se ficou isento ou aguardando aprovação'); done() }
  }
  return <div className="space-y-2">
    <Camera onFoto={setFoto} onChave={setChave} />
    {chave ? <p className="selo pago">NFC-e lida pelo QR Code</p> : <input className="campo" inputMode="numeric" placeholder="Número da nota ou romaneio" value={co} onChange={e => setCo(e.target.value)} />}
    <input className="campo" inputMode="decimal" placeholder="Valor da compra (R$)" value={valor} onChange={e => setValor(e.target.value)} />
    <button disabled={busy} className="botao" onClick={enviar}>{chave ? 'Validar e isentar' : 'Pedir aprovação'}</button>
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
  const [dia, setDia] = useState(new Date().toLocaleDateString('sv')), [gerando, setGerando] = useState(false)
  async function gerar(formato: 'pdf' | 'excel', fechamento = false) {
    setGerando(true)
    try {
      if (fechamento) await exportar(formato, 'Fechamento do dia', new Date(dia + 'T00:00:00'), new Date(dia + 'T23:59:59.999'), true)
      else await exportar(formato, 'Relatório de movimento', new Date(de), new Date(+new Date(ate) + 59999))
    } catch { alert('Não foi possível gerar o arquivo. Atualize a página e tente de novo.') }
    setGerando(false)
  }
  return <div className="space-y-3">
    {!aoVivo && <>
      <div className="cartao space-y-2"><h2 className="placar">Fechamento do dia</h2><input type="date" className="campo" value={dia} onChange={e => setDia(e.target.value)} />
        <div className="flex gap-2"><button disabled={gerando} className="botao" onClick={() => gerar('pdf', true)}>Fechamento em PDF</button><button disabled={gerando} className="botao claro" onClick={() => gerar('excel', true)}>Fechamento em Excel</button></div></div>
      <h2 className="placar">Relatório por período</h2>
      <div className="flex gap-2"><button className="botao claro" onClick={() => { setDe(inicio()); setAte(fim()) }}>Hoje</button><button className="botao claro" onClick={() => { setDe(inicio(true)); setAte(fim()) }}>Este mês</button></div>
      <label className="block">De<input type="datetime-local" className="campo" value={de} onChange={e => setDe(e.target.value)} /></label>
      <label className="block">Até<input type="datetime-local" className="campo" value={ate} onChange={e => setAte(e.target.value)} /></label>
      <button className="botao" onClick={buscar}>Gerar relatório</button>
    </>}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{tiles.map(([n, v]) => <div key={n} className="cartao"><span>{n}</span><b className="placar">{v}</b></div>)}</div>
    <div className="cartao">{['dinheiro', 'pix', 'debito', 'credito', 'outros'].map(f => <p key={f} className="flex justify-between capitalize">{f}<b>{R(pg.filter(p => p.forma === f).reduce((t, p) => t + p.valor, 0))}</b></p>)}</div>
    <div className="cartao"><h2 className="placar">Caixa por operador</h2>{[...new Set(pg.map(p => p.operador))].map(o => <p key={o} className="flex justify-between">{o}<b>{R(pg.filter(p => p.operador === o).reduce((t, p) => t + p.valor, 0))}</b></p>)}</div>
    <h2 className="placar">{aoVivo ? 'Últimas operações' : 'Movimento'}</h2>
    {ss.slice(0, aoVivo ? 8 : undefined).map(s => <div key={s.id} className="cartao"><b>{s.placa}</b> {s.status === 'aberta' ? 'no pátio' : 'saiu'}<p>{H(s.entrada)} até {H(s.saida) || 'agora'}</p>{s.isencao && <p>Isenção: {s.isencao} {s.cupom && `Nota ${s.cupom}`}<br />{s.motivo}{s.lancado_por && <><br />Lançado por: {s.lancado_por}</>}</p>}{s.foto_nota && <button className="underline" onClick={() => nota(s.foto_nota)}>Ver foto da nota</button>}</div>)}
    {!aoVivo && <div className="flex gap-2"><button disabled={gerando} className="botao" onClick={() => gerar('pdf')}>Baixar PDF</button><button disabled={gerando} className="botao claro" onClick={() => gerar('excel')}>Baixar Excel</button></div>}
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

function Pedido({ p, done }: { p: any; done: () => void }) {
  const [foto, setFoto] = useState('')
  useEffect(() => { db.storage.from('notas').createSignedUrl(p.foto_nota, 3600).then(r => setFoto(r.data?.signedUrl ?? '')) }, [p.foto_nota])
  async function decidir(ok: boolean) {
    const motivo = ok ? null : prompt('Motivo da recusa')
    if (ok ? !confirm(`Aprovar a isenção de ${p.placa}?`) : !motivo) return
    const { error } = await db.rpc('decidir', { p_id: p.id, p_aprovar: ok, p_motivo: motivo })
    if (error) alert(error.message)
    done()
  }
  return <div className="cartao space-y-2">
    <b className="placar">{p.placa}</b>
    <p>Comprovante {p.cupom?.length === 44 ? 'com QR Code' : p.cupom}, compra de {R(p.valor_compra)}<br />Entrada: {H(p.entrada)}</p>
    {foto && <a href={foto} target="_blank" rel="noreferrer"><img src={foto} alt="Foto do romaneio" className="w-full rounded-lg" /></a>}
    <div className="flex gap-2"><button className="botao" onClick={() => decidir(true)}>Aprovar</button><button className="botao claro" onClick={() => decidir(false)}>Recusar</button></div>
  </div>
}

export function Aprovacoes({ sinal, done }: { sinal: unknown; done: () => void }) {
  const [lista, setLista] = useState<any[]>([])
  useEffect(() => { db.from('parking_sessions').select().eq('status', 'aberta').eq('pedido', 'pendente').order('entrada').then(r => setLista(r.data ?? [])) }, [sinal])
  return lista.length ? <section className="space-y-2"><h2 className="placar">Isenções aguardando aprovação ({lista.length})</h2>{lista.map(p => <Pedido key={p.id} p={p} done={done} />)}</section> : null
}

export function CnpjLoja({ cap, reload }: { cap: any; reload: () => void }) {
  if (!cap) return null
  return <label className="block">CNPJ da CHINA CENTER (libera NFC-e direto)<input className="campo" inputMode="numeric" defaultValue={cap.cnpj_loja ?? ''} onBlur={async e => {
    const v = e.target.value.replace(/\D/g, '')
    if (v && v.length !== 14) return alert('O CNPJ deve ter 14 números')
    const { error } = await db.from('parking_settings').update({ cnpj_loja: v || null }).eq('id', cap.id)
    if (error) alert(error.message); reload()
  }} /></label>
}
