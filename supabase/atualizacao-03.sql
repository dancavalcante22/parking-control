begin;
set local search_path=pc,public;
alter table profiles drop constraint profiles_role_check;
alter table profiles add constraint profiles_role_check check(role in('admin','gerente','entrada','cobrador','loja'));
create or replace function exigir(variadic r text[]) returns void language plpgsql as $$
declare p text:=pc.meu_papel();
begin if p is null or not(p=any(r) or (p='gerente' and 'admin'=any(r))) then raise exception 'Sem permissão'; end if; end$$;
alter policy p on vehicles using(pc.meu_papel() in('admin','gerente','entrada','cobrador'));
alter policy pc_notas_ver on storage.objects using(bucket_id='notas' and pc.meu_papel() in('admin','gerente','cobrador','loja'));

create or replace function patio() returns table(id uuid,codigo bigint,placa text,modelo text,cor text,entrada timestamptz,isencao text,devido numeric,pago numeric) language plpgsql security definer set search_path=pc,public as $$
#variable_conflict use_column
begin
 perform exigir('admin','entrada','cobrador','loja');
 return query select s.id,s.codigo,s.placa,s.modelo,s.cor,s.entrada,s.isencao,
  case when meu_papel() in('admin','gerente','cobrador') then devido(s) end,
  case when meu_papel() in('admin','gerente','cobrador') then (select coalesce(sum(valor),0) from payments p where p.session_id=s.id and estornado_em is null) end
  from parking_sessions s where s.status='aberta' order by s.entrada desc;
end$$;

create or replace function pagar(p_id uuid,p_forma text,p_valor numeric,p_motivo text default null) returns void language plpgsql security definer set search_path=pc,public as $$
declare s parking_sessions; d numeric;
begin
 perform exigir('admin','cobrador');
 if p_forma='cortesia' then raise exception 'Cortesia só com autorização do gerente'; end if;
 select * into s from parking_sessions where id=p_id and status='aberta' for update;
 if not found then raise exception 'Sessão encerrada'; end if;
 d:=devido(s);
 if d=0 then raise exception 'Nada a pagar'; end if;
 if p_valor is distinct from d then raise exception 'O valor mudou, atualize a tela'; end if;
 insert into payments(session_id,valor,forma,por) values(p_id,d,p_forma,auth.uid());
 perform log('pagamento',jsonb_build_object('sessao',p_id,'valor',d,'forma',p_forma));
end$$;

create function autorizar(p_id uuid,p_motivo text) returns void language plpgsql security definer set search_path=pc,public as $$
begin
 perform exigir('admin');
 if length(trim(coalesce(p_motivo,'')))<5 then raise exception 'Descreva o motivo'; end if;
 update parking_sessions set isencao='cortesia',motivo=p_motivo||' (autorizado por '||(select nome from profiles where id=auth.uid())||')' where id=p_id and status='aberta' and isencao is null;
 if not found then raise exception 'Veículo já isento ou já saiu'; end if;
 perform log('liberacao',jsonb_build_object('sessao',p_id,'motivo',p_motivo));
end$$;

create or replace function registrar_saida(p_id uuid) returns void language plpgsql security definer set search_path=pc,public as $$
declare s parking_sessions;
begin
 perform exigir('admin','cobrador');
 select * into s from parking_sessions where id=p_id and status='aberta' for update;
 if not found then raise exception 'Saída já registrada'; end if;
 if devido(s)>0 then raise exception 'Há valor pendente'; end if;
 if s.isencao is null and meu_papel() not in('admin','gerente') and not exists(select 1 from payments where session_id=p_id and estornado_em is null and valor>0) then raise exception 'Saída sem pagamento exige autorização do gerente'; end if;
 update parking_sessions set status='finalizada',saida=now(),saida_por=auth.uid() where id=p_id;
 perform log('saida',jsonb_build_object('placa',s.placa));
end$$;

create or replace function estornar(p_pagamento uuid,p_motivo text) returns void language plpgsql security definer set search_path=pc,public as $$
begin
 perform exigir('admin');
 if coalesce(p_motivo,'')='' then raise exception 'Informe o motivo'; end if;
 update payments set estornado_em=now(),estornado_por=auth.uid(),motivo_estorno=p_motivo where id=p_pagamento and estornado_em is null;
 if not found then raise exception 'Pagamento não encontrado'; end if;
 perform log('estorno',jsonb_build_object('pagamento',p_pagamento,'motivo',p_motivo));
end$$;
notify pgrst,'reload schema';
commit;
