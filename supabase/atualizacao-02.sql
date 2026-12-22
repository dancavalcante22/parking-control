begin;
set local search_path=pc,public;
alter table parking_sessions add column foto_nota text;
insert into storage.buckets(id,name,public) values('notas','notas',false) on conflict do nothing;
create policy pc_notas_envio on storage.objects for insert to authenticated with check(bucket_id='notas' and pc.meu_papel() in('admin','loja'));
create policy pc_notas_ver on storage.objects for select to authenticated using(bucket_id='notas' and pc.meu_papel() in('admin','cobrador','loja'));

drop function isentar_loja(uuid,text,numeric);
create function isentar_loja(p_id uuid,p_cupom text,p_valor numeric,p_foto text) returns void language plpgsql security definer set search_path=pc,public as $$
begin
 perform exigir('admin','loja');
 if coalesce(trim(p_cupom),'')='' then raise exception 'Informe o C.O. da nota'; end if;
 if not exists(select 1 from storage.objects where bucket_id='notas' and name=p_foto) then raise exception 'Envie a foto da nota'; end if;
 if coalesce(p_valor,0)<=0 or p_valor<(select compra_minima from parking_settings) then raise exception 'Valor da compra abaixo do mínimo'; end if;
 update parking_sessions set isencao='loja',motivo='Consumo CHINA CENTER',cupom=upper(trim(p_cupom)),valor_compra=p_valor,foto_nota=p_foto where id=p_id and status='aberta' and isencao is null;
 if not found then raise exception 'Veículo já isento ou já saiu'; end if;
 perform log('isencao_loja',jsonb_build_object('sessao',p_id,'cupom',p_cupom,'compra',p_valor));
 insert into notifications(texto) select 'CHINA CENTER isentou '||placa from parking_sessions where id=p_id;
exception when unique_violation then raise exception 'Este C.O. já foi usado';
end$$;

drop function patio();
create function patio() returns table(id uuid,codigo bigint,placa text,modelo text,cor text,entrada timestamptz,isencao text,devido numeric,pago numeric) language plpgsql security definer set search_path=pc,public as $$
#variable_conflict use_column
begin
 perform exigir('admin','entrada','cobrador','loja');
 return query select s.id,s.codigo,s.placa,s.modelo,s.cor,s.entrada,s.isencao,
  case when meu_papel() in('admin','cobrador') then devido(s) end,
  case when meu_papel() in('admin','cobrador') then (select coalesce(sum(valor),0) from payments p where p.session_id=s.id and estornado_em is null) end
  from parking_sessions s where s.status='aberta' order by s.entrada desc;
end$$;

create function relatorio(p_de timestamptz,p_ate timestamptz) returns jsonb language plpgsql security definer set search_path=pc,public as $$
begin
 perform exigir('admin');
 return jsonb_build_object(
 'sessoes',(select coalesce(jsonb_agg(to_jsonb(s)-'tarifa' order by s.entrada desc),'[]') from parking_sessions s where s.entrada between p_de and p_ate or s.saida between p_de and p_ate),
 'pagamentos',(select coalesce(jsonb_agg(jsonb_build_object('placa',s.placa,'valor',p.valor,'forma',p.forma,'em',p.criado_em,'estornado',p.estornado_em is not null,'operador',u.nome) order by p.criado_em desc),'[]') from payments p join parking_sessions s on s.id=p.session_id join profiles u on u.id=p.por where p.criado_em between p_de and p_ate));
end$$;
notify pgrst,'reload schema';
commit;
