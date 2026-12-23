begin;
set local search_path=pc,public;
alter table parking_settings add column cnpj_loja text;
drop function isentar_loja(uuid,text,numeric,text,text);
create function isentar_loja(p_id uuid,p_valor numeric,p_foto text,p_cupom text default null,p_chave text default null) returns void language plpgsql security definer set search_path=pc,public as $$
declare cnpj text; direto boolean:=false; soma int;
begin
 perform exigir('admin','loja');
 select regexp_replace(coalesce(cnpj_loja,''),'\D','','g') into cnpj from parking_settings;
 if not exists(select 1 from storage.objects where bucket_id='notas' and name=p_foto) then raise exception 'Envie a foto do comprovante'; end if;
 if coalesce(p_valor,0)<=0 or p_valor<(select compra_minima from parking_settings) then raise exception 'Valor da compra abaixo do mínimo'; end if;
 if p_chave is not null then
  if p_chave !~ '^\d{44}$' or substr(p_chave,21,2)<>'65' then raise exception 'QR Code não é de uma NFC-e'; end if;
  select sum(substr(p_chave,i,1)::int*(2+(43-i)%8)) into soma from generate_series(1,43) i;
  if right(p_chave,1)::int<>(case when soma%11<2 then 0 else 11-soma%11 end) then raise exception 'Chave da nota inválida'; end if;
  if length(cnpj)=14 then
   if substr(p_chave,7,14)<>cnpj then raise exception 'Nota não é da CHINA CENTER'; end if;
   if substr(p_chave,3,4)<>to_char(now() at time zone 'America/Sao_Paulo','YYMM') then raise exception 'Nota de outro mês'; end if;
   direto:=true;
  end if;
 elsif coalesce(trim(p_cupom),'')='' then raise exception 'Informe o número do comprovante';
 end if;
 update parking_sessions set comprovante=case when p_chave is null then 'romaneio' else 'nfce' end,cupom=coalesce(p_chave,trim(p_cupom)),valor_compra=p_valor,foto_nota=p_foto,
  pedido=case when not direto then 'pendente' end,isencao=case when direto then 'loja' end,motivo='Consumo CHINA CENTER'
  where id=p_id and status='aberta' and isencao is null and pedido is distinct from 'pendente';
 if not found then raise exception 'Veículo já isento, aguardando aprovação ou já saiu'; end if;
 perform log('isencao_loja',jsonb_build_object('sessao',p_id,'chave',p_chave,'numero',p_cupom,'compra',p_valor,'foto',p_foto,'direto',direto));
 insert into notifications(texto) select case when direto then 'CHINA CENTER isentou ' else 'Aprovação pendente: ' end||placa from parking_sessions where id=p_id;
exception when unique_violation then raise exception 'Esta nota ou número já foi usado';
end$$;
notify pgrst,'reload schema';
commit;
