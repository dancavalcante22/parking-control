import { db } from './App'
type Secao = { nome: string; cab: string[]; linhas: any[][]; moeda?: number[] }
const R = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const H = (d?: string | Date) => d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''
const formas: Record<string, string> = { dinheiro: 'Dinheiro', pix: 'PIX', debito: 'Débito', credito: 'Crédito', cortesia: 'Cortesia', outros: 'Outros' }
const isencoes: Record<string, string> = { loja: 'CHINA CENTER', cortesia: 'Liberação do gerente', desconto: 'Desconto' }
const soma = (l: any[]) => Math.round(l.reduce((t, p) => t + Number(p.valor), 0) * 100) / 100
const nota = (c?: string) => !c ? '' : c.length === 44 ? `NFC-e nº ${Number(c.slice(25, 34))}` : c

function montar(d: any, patio: any[], de: Date, ate: Date): Secao[] {
  const ss: any[] = d.sessoes, todos: any[] = d.pagamentos, pg = todos.filter(p => !p.estornado)
  const dentro = (x?: string) => !!x && new Date(x) >= de && new Date(x) <= ate
  const saidas = ss.filter(s => dentro(s.saida))
  const media = saidas.length ? Math.round(saidas.reduce((t, s) => t + (+new Date(s.saida) - +new Date(s.entrada)) / 60000, 0) / saidas.length) : 0
  const operadores = [...new Set(pg.map(p => p.operador))]
  const colunas = ['dinheiro', 'pix', 'debito', 'credito', 'outros']
  return [
    { nome: 'Resumo', cab: ['Indicador', 'Valor'], linhas: [['Faturamento total', R(soma(pg))], ['Dinheiro esperado no caixa', R(soma(pg.filter(p => p.forma === 'dinheiro')))], ['Entradas', ss.filter(s => dentro(s.entrada)).length], ['Saídas', saidas.length], ['Veículos no pátio na emissão', patio.length], ['Isenções CHINA CENTER', ss.filter(s => s.isencao === 'loja').length], ['Liberações do gerente', ss.filter(s => s.isencao === 'cortesia').length], ['Pagamentos estornados', todos.length - pg.length], ['Permanência média (min)', media]] },
    { nome: 'Caixa por operador', cab: ['Operador', ...colunas.map(f => formas[f]), 'Total'], moeda: [1, 2, 3, 4, 5, 6], linhas: [...operadores.map(o => { const l = pg.filter(p => p.operador === o); return [o, ...colunas.map(f => soma(l.filter(p => p.forma === f))), soma(l)] }), ['TOTAL', ...colunas.map(f => soma(pg.filter(p => p.forma === f))), soma(pg)]] },
    { nome: 'Pagamentos', cab: ['Data e hora', 'Placa', 'Forma', 'Valor', 'Operador', 'Situação'], moeda: [3], linhas: todos.map(p => [H(p.em), p.placa, formas[p.forma], Number(p.valor), p.operador, p.estornado ? 'ESTORNADO' : 'Confirmado']) },
    { nome: 'Veículos', cab: ['Ticket', 'Placa', 'Modelo', 'Entrada', 'Saída', 'Situação'], linhas: ss.map(s => [s.codigo, s.placa, [s.modelo, s.cor].filter(Boolean).join(' '), H(s.entrada), H(s.saida), s.status === 'aberta' ? 'No pátio' : 'Finalizado']) },
    { nome: 'Isenções e liberações', cab: ['Placa', 'Tipo', 'Comprovante', 'Compra', 'Aprovação', 'Motivo', 'Lançado por'], moeda: [3], linhas: ss.filter(s => s.isencao || s.pedido).map(s => [s.placa, isencoes[s.isencao] ?? 'Sem isenção', nota(s.cupom), s.valor_compra ?? '', s.pedido ?? 'direta', s.motivo ?? '', s.lancado_por ?? '']) },
    { nome: 'No pátio agora', cab: ['Ticket', 'Placa', 'Modelo', 'Entrada'], linhas: patio.map(c => [c.codigo, c.placa, [c.modelo, c.cor].filter(Boolean).join(' '), H(c.entrada)]) },
  ]
}

function baixar(dados: BlobPart, nome: string, type: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([dados], { type })); a.download = nome; a.click()
}

export async function exportar(formato: 'pdf' | 'excel', titulo: string, de: Date, ate: Date, fechamento = false) {
  const [rel, pat] = await Promise.all([db.rpc('relatorio', { p_de: de.toISOString(), p_ate: ate.toISOString() }), db.rpc('patio')])
  if (rel.error || pat.error) return alert((rel.error ?? pat.error)!.message)
  const secoes = montar(rel.data, pat.data ?? [], de, ate), periodo = `Período: ${H(de)} a ${H(ate)}`, emitido = `Emitido em ${H(new Date())}`
  const arquivo = `${fechamento ? 'fechamento' : 'relatorio'}-${de.toLocaleDateString('sv')}`
  if (formato === 'pdf') {
    const { jsPDF } = await import('jspdf'), { default: tabela } = await import('jspdf-autotable')
    const doc = new jsPDF({ orientation: 'landscape' })
    doc.setFontSize(16).text(`Estacionamento Caxias Center - ${titulo}`, 14, 16)
    doc.setFontSize(10).text(`${periodo}    ${emitido}`, 14, 23)
    let y = 32
    for (const s of secoes) {
      if (y > 170) { doc.addPage(); y = 16 }
      doc.setFontSize(12).text(s.nome, 14, y)
      tabela(doc, { startY: y + 3, head: [s.cab], body: s.linhas.length ? s.linhas.map(l => l.map((v, i) => s.moeda?.includes(i) && v !== '' ? R(v) : String(v))) : [[{ content: 'Sem registros no período', colSpan: s.cab.length }]], theme: 'striped', styles: { fontSize: 9 }, headStyles: { fillColor: [23, 32, 43], textColor: [245, 196, 0] } })
      y = (doc as any).lastAutoTable.finalY + 10
    }
    if (fechamento) {
      if (y > 165) { doc.addPage(); y = 16 }
      doc.setFontSize(11).text('Dinheiro contado: R$ ______________      Diferença: R$ ______________', 14, y + 6)
      doc.text('Cobrador: ______________________________      Gerente: ______________________________', 14, y + 22)
    }
    const total = doc.getNumberOfPages()
    for (let i = 1; i <= total; i++) { doc.setPage(i); doc.setFontSize(8).text(`Página ${i} de ${total}`, 270, 203) }
    doc.save(`${arquivo}.pdf`)
  } else {
    const { default: Excel } = await import('exceljs')
    const wb = new Excel.Workbook()
    for (const s of secoes) {
      const ws = wb.addWorksheet(s.nome, { views: [{ state: 'frozen', ySplit: 4 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
      ws.addRow([`Estacionamento Caxias Center - ${titulo}: ${s.nome}`]).font = { bold: true, size: 14 }
      ws.addRow([`${periodo}    ${emitido}`]); ws.addRow([])
      ws.addRow(s.cab).eachCell(c => { c.font = { bold: true, color: { argb: 'FFF5C400' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17202B' } } })
      s.linhas.forEach(l => { const row = ws.addRow(l); s.moeda?.forEach(i => { row.getCell(i + 1).numFmt = '"R$" #,##0.00' }); row.eachCell(c => { c.border = { bottom: { style: 'thin', color: { argb: 'FFD0D5DD' } } } }) })
      s.cab.forEach((h, i) => { ws.getColumn(i + 1).width = Math.min(60, Math.max(16, h.length + 4, ...s.linhas.map(l => String(l[i] ?? '').length + 3))) })
    }
    baixar(await wb.xlsx.writeBuffer(), `${arquivo}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  }
}
