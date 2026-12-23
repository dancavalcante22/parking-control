begin;
set local search_path=pc,public;
alter table parking_sessions add column comprovante text, add column pedido text check(pedido in('pendente','aprovado','recusado'));

create or replace function normaliza_cupom() returns trigger language plpgsql as $$
declare n text;
begin
 if new.cupom is not null then
  n:=ltrim(regexp_replace(new.cupom,'\D','','g'),'0');
  if n='' then raise exception 'Número inválido'; end if;
  new.cupom:=case when new.comprovante='romaneio' then 'R-'||n else n end;
 end if;
 return new;
end$$;
drop trigger if exists pc_normaliza_cupom on parking_sessions;
create trigger pc_normaliza_cupom before update of cupom on parking_sessions for each row execute function normaliza_cupom();

drop function isentar_loja(uuid,text,numeric,text);
create function isentar_loja(p_id uuid,p_cupom text,p_valor numeric,p_foto text,p_tipo text default 'nfce') returns void language plpgsql security definer set search_path=pc,public as $$
declare r boolean:=p_tipo='romaneio';
begin
 perform exigir('admin','loja');
 if p_tipo not in('nfce','romaneio') then raise exception 'Tipo inválido'; end if;
 if coalesce(trim(p_cupom),'')='' then raise exception 'Informe o número do comprovante'; end if;
 if not exists(select 1 from storage.objects where bucket_id='notas' and name=p_foto) then raise exception 'Envie a foto do comprovante'; end if;
 if coalesce(p_valor,0)<=0 or p_valor<(select compra_minima from parking_settings) then raise exception 'Valor da compra abaixo do mínimo'; end if;
 update parking_sessions set comprovante=p_tipo,cupom=trim(p_cupom),valor_compra=p_valor,foto_nota=p_foto,pedido=case when r then 'pendente' end,isencao=case when r then null else 'loja' end,motivo='Consumo CHINA CENTER'
  where id=p_id and status='aberta' and isencao is null and pedido is distinct from 'pendente';
 if not found then raise exception 'Veículo já isento, aguardando aprovação ou já saiu'; end if;
 perform log('isencao_loja',jsonb_build_object('sessao',p_id,'tipo',p_tipo,'numero',p_cupom,'compra',p_valor,'foto',p_foto));
 insert into notifications(texto) select case when r then 'Aprovação pendente: ' else 'CHINA CENTER isentou ' end||placa from parking_sessions where id=p_id;
exception when unique_violation then raise exception 'Este número já foi usado';
end$$;

create function decidir(p_id uuid,p_aprovar boolean,p_motivo text default null) returns void language plpgsql security definer set search_path=pc,public as $$
declare s parking_sessions; quem text;
begin
 perform exigir('admin');
 select * into s from parking_sessions where id=p_id and status='aberta' and pedido='pendente' for update;
 if not found then raise exception 'Pedido já decidido ou veículo já saiu'; end if;
 select nome into quem from profiles where id=auth.uid();
 if p_aprovar then
  if exists(select 1 from payments where session_id=p_id and estornado_em is null and valor>0) then raise exception 'Veículo já pago. Recuse o pedido ou estorne antes'; end if;
  update parking_sessions set pedido='aprovado',isencao='loja',motivo='Romaneio aprovado por '||quem where id=p_id;
 else
  if coalesce(trim(p_motivo),'')='' then raise exception 'Informe o motivo da recusa'; end if;
  update parking_sessions set pedido='recusado',cupom=null,motivo='Romaneio recusado por '||quem||': '||p_motivo where id=p_id;
 end if;
 perform log('decisao_romaneio',jsonb_build_object('sessao',p_id,'aprovado',p_aprovar,'numero',s.cupom,'motivo',p_motivo));
 insert into notifications(texto) values(case when p_aprovar then 'Isenção aprovada: ' else 'Isenção recusada: ' end||s.placa);
end$$;

drop function patio();
create function patio() returns table(id uuid,codigo bigint,placa text,modelo text,cor text,entrada timestamptz,isencao text,devido numeric,pago numeric,pedido text) language plpgsql security definer set search_path=pc,public as $$
#variable_conflict use_column
begin
 perform exigir('admin','entrada','cobrador','loja');
 return query select s.id,s.codigo,s.placa,s.modelo,s.cor,s.entrada,s.isencao,
  case when meu_papel() in('admin','gerente','cobrador') then devido(s) end,
  case when meu_papel() in('admin','gerente','cobrador') then (select coalesce(sum(valor),0) from payments p where p.session_id=s.id and estornado_em is null) end,
  s.pedido from parking_sessions s where s.status='aberta' order by s.entrada desc;
end$$;
notify pgrst,'reload schema';
commit;
