# Parking Control

## Instalação
1. Crie um projeto em supabase.com e execute `supabase/schema.sql` no SQL Editor.
   Em seguida, nas configurações da Data API, adicione `pc` em "Exposed schemas".
2. Em Authentication, desative o cadastro público e crie os usuários (e-mail e senha).
3. Libere cada um no SQL Editor (papéis: admin, entrada, cobrador, loja):
   `update pc.profiles set role='loja', ativo=true, nome='CHINA CENTER' where nome='loja@exemplo.com';`
   Para permitir desconto ou estorno: `pode_desconto=true`, `pode_estorno=true`.
4. Envie esta pasta a um repositório GitHub (branch main). Em Settings > Secrets > Actions, crie
   VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY. Em Settings > Pages, escolha "GitHub Actions".
5. No celular, abra o link e use "Adicionar à tela inicial".

Estorno (ainda sem tela): `select pc.estornar('ID_DO_PAGAMENTO','motivo');` deve ser chamado por um usuário logado.

## Regra da CHINA CENTER (alteração do projeto)
O perfil `loja` vê os veículos presentes, sem valores de cobrança. Ao selecionar um veículo, informa o número
e o valor do cupom e isenta o estacionamento. Cada cupom vale uma vez e tudo fica na auditoria.
A isenção vale até a saída do veículo.

## Testar antes de usar
Dois celulares, entrada, aviso, pagamento, isenção, cupom repetido, saída, lotação, placa duplicada,
troca de tarifa, sem internet e acesso de cada perfil.

## Pendente
Foto, Web Push com o app fechado, telas de funcionários, histórico, auditoria e estorno, criação de novas
tarifas/promoções na tela, relatórios completos e testes automatizados.
